import { createFileRoute } from "@tanstack/react-router";
import { formatDate, todayISO } from "@/lib/dates";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { MessageCircle, Save } from "lucide-react";
import { PageHeader, PageBody } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WhatsAppQueueDialog } from "@/components/app/whatsapp-queue-dialog";
import { absentBatchLabel, batchesApi, attendanceApi } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { can } from "@/lib/rbac";
import type { Database } from "@/integrations/supabase/types";
import { openWhatsApp, renderTemplate } from "@/lib/whatsapp";
import { logMessage } from "@/lib/api/messages";
import { getTemplates, getInstitute } from "@/lib/academy-settings";

type Status = Database["public"]["Enums"]["attendance_status"];

export const Route = createFileRoute("/app/attendance")({
  validateSearch: (s: Record<string, unknown>): { batch?: string } => ({
    batch: typeof s.batch === "string" ? s.batch : undefined,
  }),
  component: AttendancePage,
});

const STATUS_COLORS: Record<Status, string> = {
  present: "bg-success text-success-foreground",
  absent: "bg-destructive text-destructive-foreground",
  late: "bg-warning text-warning-foreground",
  excused: "bg-muted text-muted-foreground",
};

function AttendancePage() {
  const qc = useQueryClient();
  const { batch: batchParam } = Route.useSearch();
  const { user, roles } = useAuth();
  const canWrite = can("attendance:write", roles);
  const { data: batches = [] } = useQuery({
    queryKey: ["batches"],
    queryFn: () => batchesApi.list(),
  });
  const [batchId, setBatchId] = useState<string>(batchParam ?? "");
  const [date, setDate] = useState<string>(todayISO());

  const { data: dayStatus } = useQuery({
    queryKey: ["attendance-day-status", date],
    queryFn: () => attendanceApi.dayStatus(date),
  });
  const scheduledBatches = batches.filter((b) => dayStatus?.scheduled.has(b.id));
  const pendingBatches = scheduledBatches.filter((b) => !dayStatus?.marked.get(b.id));
  const markedBatches = batches.filter((b) => dayStatus?.marked.get(b.id));
  const otherBatches = batches.filter(
    (b) => !dayStatus?.scheduled.has(b.id) && !dayStatus?.marked.get(b.id),
  );

  useEffect(() => {
    if (batchParam) setBatchId(batchParam);
  }, [batchParam]);

  useEffect(() => {
    if (batchId || !batches[0] || !dayStatus) return;
    setBatchId((pendingBatches[0] ?? scheduledBatches[0] ?? batches[0]).id);
  }, [batches, batchId, dayStatus, pendingBatches, scheduledBatches]);

  const { data: roster = [] } = useQuery({
    queryKey: ["batch-roster", batchId],
    queryFn: () => batchesApi.roster(batchId),
    enabled: Boolean(batchId),
  });

  const { data: existing = [] } = useQuery({
    queryKey: ["attendance", batchId, date],
    queryFn: () => attendanceApi.listForBatchDate(batchId, date),
    enabled: Boolean(batchId && date),
  });

  const [marks, setMarks] = useState<Record<string, Status>>({});

  const initial = useMemo(() => {
    const m: Record<string, Status> = {};
    existing.forEach((a) => {
      m[a.student_id] = a.status;
    });
    return m;
  }, [existing]);

  useEffect(() => {
    setMarks({});
  }, [batchId, date]);
  const merged = { ...initial, ...marks };

  const [queueIds, setQueueIds] = useState<string[] | null>(null);
  const saveMut = useMutation({
    mutationFn: async () => {
      const rows = roster
        .filter((s) => merged[s.id])
        .map((s) => ({
          student_id: s.id,
          batch_id: batchId,
          date,
          status: merged[s.id],
          marked_by: user?.id,
        }));
      if (rows.length === 0) return;
      await attendanceApi.upsertMany(rows);
    },
    onSuccess: () => {
      toast.success(
        roster.every((s) => merged[s.id]) ? "Register complete" : "Partial register saved",
      );
      const absIds = roster.filter((s) => merged[s.id] === "absent").map((s) => s.id);
      if (absIds.length) setQueueIds(absIds);
      qc.invalidateQueries({ queryKey: ["attendance", batchId, date] });
      qc.invalidateQueries({ queryKey: ["attendance-day-status", date] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setMarks({});
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function markAll(s: Status) {
    const m: Record<string, Status> = {};
    roster.forEach((r) => {
      m[r.id] = s;
    });
    setMarks(m);
  }

  const present = roster.filter((s) => merged[s.id] === "present").length;
  const absent = roster.filter((s) => merged[s.id] === "absent").length;

  const batchName = batches.find((b) => b.id === batchId)?.name ?? "—";

  async function sendAbsentReminder(s: (typeof roster)[number]) {
    const groups = await attendanceApi.absenteesGrouped(date).catch(() => []);
    const g = groups.find((x) => x.student.id === s.id);
    const label = g ? absentBatchLabel(g.absentBatches, g.presentBatches) : batchName;
    const useMother = s.preferred_contact === "mother";
    const phone = useMother
      ? (s.mother_phone ?? s.parent_phone ?? s.father_phone ?? s.phone ?? null)
      : (s.father_phone ?? s.parent_phone ?? s.mother_phone ?? s.phone ?? null);
    const parentName = useMother
      ? (s.mother_name ?? s.parent_name ?? s.father_name ?? "Parent")
      : (s.father_name ?? s.parent_name ?? s.mother_name ?? "Parent");
    const msg = renderTemplate(getTemplates().attendance_absent, {
      student_name: s.full_name,
      parent_name: parentName,
      batch_name: label,
      date,
      academy_name: getInstitute().name,
    });
    const ok = openWhatsApp(phone, msg);
    logMessage([
      {
        kind: "attendance_absent",
        title: "Attendance alert",
        message: msg,
        status: ok ? "draft" : "failed",
        recipient_name: s.full_name,
        recipient_phone: phone,
        student_id: s.id,
      },
    ]);
    if (!ok) toast.error("No parent/student phone on file.");
    else toast.info("Confirm sending in Messages after you send the draft.");
    return ok;
  }

  return (
    <>
      <PageHeader
        title="Attendance"
        actions={
          canWrite && roster.length > 0 ? (
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => saveMut.mutate()}
              disabled={saveMut.isPending || !roster.some((s) => merged[s.id])}
            >
              <Save className="h-4 w-4" />
              Save
            </Button>
          ) : null
        }
      />
      <PageBody>
        {dayStatus ? (
          pendingBatches.length > 0 ? (
            <div className="mb-4 rounded-lg border border-warning/50 bg-warning/10 p-4">
              <p className="text-sm font-semibold text-warning">
                {pendingBatches.length} batch{pendingBatches.length === 1 ? "" : "es"} still pending
                for {formatDate(date)}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {pendingBatches.map((b) => {
                  const slots = dayStatus.slots.get(b.id) ?? [];
                  return (
                    <Button
                      key={b.id}
                      size="sm"
                      variant={batchId === b.id ? "default" : "outline"}
                      onClick={() => setBatchId(b.id)}
                      className="h-auto flex-col items-start gap-0 py-1.5"
                    >
                      <span className="font-semibold">
                        Mark {b.name} · {dayStatus.progress.get(b.id)}
                      </span>
                      {slots[0] ? (
                        <span className="text-[11px] font-normal opacity-80">
                          {slots.map((s) => s.label).join(" · ")}
                        </span>
                      ) : null}
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : scheduledBatches.length > 0 ? (
            <div className="mb-4 rounded-lg border border-success/50 bg-success/10 p-3 text-sm font-medium text-success">
              ✓ All {scheduledBatches.length} scheduled batches are marked for {formatDate(date)}.
            </div>
          ) : (
            <div className="mb-4 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
              No classes in the published timetable for {formatDate(date)}.
            </div>
          )
        ) : null}
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label>Batch</Label>
            <Select value={batchId} onValueChange={setBatchId}>
              <SelectTrigger className="h-9 w-full sm:w-[220px]">
                <SelectValue placeholder="Select batch" />
              </SelectTrigger>
              <SelectContent>
                {[...pendingBatches, ...batches.filter((b) => !pendingBatches.includes(b))].map(
                  (b) => {
                    const n = dayStatus?.marked.get(b.id) ?? 0;
                    const sched = dayStatus?.scheduled.has(b.id);
                    return (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                        {n > 0 ? ` · ✓ Marked (${n})` : sched ? " · Pending" : ""}
                      </SelectItem>
                    );
                  },
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Date</Label>
            <Input
              type="date"
              className="h-9 w-full sm:w-[180px]"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          {canWrite && roster.length > 0 && (
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="outline" onClick={() => markAll("present")}>
                All present
              </Button>
              <Button size="sm" variant="outline" onClick={() => markAll("absent")}>
                All absent
              </Button>
            </div>
          )}
        </div>

        <div className="mb-4 rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-semibold">Batch status for this date</p>
          <StatusGroup
            title={`Pending (${pendingBatches.length})`}
            empty="No pending batches — all scheduled batches are marked."
            items={pendingBatches.map((b) => ({ id: b.id, name: b.name }))}
            tone="warning"
            selected={batchId}
            onPick={setBatchId}
          />
          <StatusGroup
            title={`Marked (${markedBatches.length})`}
            empty="Nothing marked yet."
            items={markedBatches.map((b) => ({
              id: b.id,
              name: `${b.name} · ${dayStatus?.marked.get(b.id) ?? 0}`,
            }))}
            tone="success"
            selected={batchId}
            onPick={setBatchId}
          />
          {otherBatches.length > 0 ? (
            <StatusGroup
              title={`Not in timetable today (${otherBatches.length})`}
              empty=""
              items={otherBatches.map((b) => ({ id: b.id, name: b.name }))}
              tone="muted"
              selected={batchId}
              onPick={setBatchId}
            />
          ) : null}
        </div>

        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Stat
            label={`${batchName} · ${roster.filter((s) => merged[s.id]).length}/${roster.length} · ${(dayStatus?.marked.get(batchId) ?? 0) > 0 ? "Saved" : "Not saved yet"}`}
            value={String(roster.length)}
          />
          <Stat label="Present" value={String(present)} />
          <Stat label="Absent" value={String(absent)} />
        </div>

        <div className="overflow-hidden rounded-lg border border-border bg-card">
          {roster.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No students in this batch.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Admission #</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {roster.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-medium">{s.full_name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{s.admission_no}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {(["present", "absent", "late", "excused"] as Status[]).map((st) => {
                          const active = merged[s.id] === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={!canWrite}
                              onClick={() => setMarks((m) => ({ ...m, [s.id]: st }))}
                              className={`h-7 rounded-md border px-2.5 text-xs capitalize transition-colors ${active ? STATUS_COLORS[st] + " border-transparent" : "border-border bg-background text-muted-foreground hover:text-foreground"}`}
                            >
                              {st[0].toUpperCase()}
                            </button>
                          );
                        })}
                        {merged[s.id] === "absent" && (
                          <button
                            type="button"
                            onClick={() => sendAbsentReminder(s)}
                            title="Send WhatsApp to parent"
                            className="ml-2 inline-flex h-7 items-center gap-1 rounded-md border border-success/30 bg-success/10 px-2 text-xs text-success hover:bg-success/20"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Send msg
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </PageBody>
      <WhatsAppQueueDialog
        open={Boolean(queueIds)}
        onOpenChange={(v) => !v && setQueueIds(null)}
        title={`${queueIds?.length ?? 0} absent today`}
        items={(queueIds ?? []).flatMap((id) => {
          const s = roster.find((r) => r.id === id);
          return s ? [{ id, name: s.full_name, sub: batchName }] : [];
        })}
        onSend={(it) => {
          const s = roster.find((r) => r.id === it.id);
          return s ? sendAbsentReminder(s) : false;
        }}
      />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-lg font-semibold">{value}</p>
    </div>
  );
}

function StatusGroup({
  title,
  empty,
  items,
  tone,
  selected,
  onPick,
}: {
  title: string;
  empty: string;
  items: { id: string; name: string }[];
  tone: "warning" | "success" | "muted";
  selected: string;
  onPick: (id: string) => void;
}) {
  const cls = {
    warning: "border-warning/40 bg-warning/10 text-warning",
    success: "border-success/40 bg-success/10 text-success",
    muted: "border-border bg-muted/40 text-muted-foreground",
  }[tone];
  return (
    <div className="mt-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {items.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onPick(b.id)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium ${cls} ${
                selected === b.id ? "ring-2 ring-primary" : ""
              }`}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
