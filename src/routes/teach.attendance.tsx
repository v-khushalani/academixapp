import { createFileRoute } from "@tanstack/react-router";
import { todayISO } from "@/lib/dates";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Save, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { myBatches, myFaculty, mySlots } from "@/lib/api/teach";
import { attendanceApi, batchesApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Search = { batch?: string };

export const Route = createFileRoute("/teach/attendance")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    batch: typeof s.batch === "string" ? s.batch : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Mark Attendance — Teacher Portal" },
      { name: "description", content: "Tap present or absent for your batch and save." },
      { property: "og:title", content: "Mark Attendance — Teacher Portal" },
      { property: "og:description", content: "Fast attendance marking on mobile." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TeachAttendance,
});

function TeachAttendance() {
  const { batch: batchParam } = Route.useSearch();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [batchId, setBatchId] = useState<string>(batchParam ?? "");
  const [date, setDate] = useState(todayISO());
  const [marks, setMarks] = useState<Record<string, "present" | "absent" | "late" | "excused">>({});

  const { data: faculty } = useQuery({
    queryKey: ["my-faculty", user?.id],
    queryFn: () => myFaculty(user?.id, user?.email),
    enabled: Boolean(user),
  });
  const { data: batches = [] } = useQuery({
    queryKey: ["my-batches", faculty?.id],
    queryFn: () => myBatches(faculty!.id),
    enabled: Boolean(faculty?.id),
  });
  const { data: dayStatus } = useQuery({
    queryKey: ["attendance-day-status", date],
    queryFn: () => attendanceApi.dayStatus(date),
    enabled: Boolean(faculty?.id),
  });
  const { data: todaySlots = [] } = useQuery({
    queryKey: ["my-slots-dow", faculty?.id, date],
    queryFn: () => mySlots(faculty!.id, date),
    enabled: Boolean(faculty?.id),
  });
  const todayIds = new Set(todaySlots.map((s) => s.batch_id).filter(Boolean) as string[]);
  const todayBatches = batches.filter((b) => todayIds.has(b.id));
  const otherBatches = batches.filter((b) => !todayIds.has(b.id));
  const label = (b: { id: string; name: string }) => {
    const n = dayStatus?.marked.get(b.id) ?? 0;
    return n > 0 ? `${b.name} · ✓ Marked` : todayIds.has(b.id) ? `${b.name} · Pending` : b.name;
  };
  useEffect(() => {
    if (batchId || !batches[0] || !dayStatus) return;
    const pending = todayBatches.find((b) => !dayStatus.marked.get(b.id));
    setBatchId((pending ?? todayBatches[0] ?? batches[0]).id);
  }, [batches, batchId, dayStatus, todayBatches]);

  const { data: roster = [] } = useQuery({
    queryKey: ["teach-roster", batchId],
    queryFn: () => batchesApi.roster(batchId),
    enabled: Boolean(batchId),
  });
  const { data: existing = [] } = useQuery({
    queryKey: ["teach-att", batchId, date],
    queryFn: () => attendanceApi.listForBatchDate(batchId, date),
    enabled: Boolean(batchId),
  });

  const initial = useMemo(() => {
    const m: Record<string, "present" | "absent" | "late" | "excused"> = {};
    existing.forEach((a) => {
      m[a.student_id] = a.status;
    });
    return m;
  }, [existing]);
  useEffect(() => setMarks({}), [batchId, date]);
  const merged = { ...initial, ...marks };

  const save = useMutation({
    mutationFn: async () => {
      const rows = roster
        .filter((s) => merged[s.id])
        .map((s) => ({
          student_id: s.id,
          batch_id: batchId,
          date,
          status: merged[s.id],
          marked_by: user?.id ?? null,
        }));
      await attendanceApi.upsertMany(rows);
    },
    onSuccess: () => {
      toast.success("Attendance saved");
      qc.invalidateQueries({ queryKey: ["teach-att", batchId, date] });
      qc.invalidateQueries({ queryKey: ["attendance-day-status", date] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setMarks({});
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save"),
  });

  const presentCount = roster.filter((s) => ["present", "late"].includes(merged[s.id])).length;

  return (
    <div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <h1 className="text-xl font-semibold">Mark attendance</h1>
      <div className="mt-3 flex flex-wrap gap-2">
        <Select value={batchId} onValueChange={setBatchId}>
          <SelectTrigger className="h-9 w-full sm:w-[190px]">
            <SelectValue placeholder="Select batch" />
          </SelectTrigger>
          <SelectContent>
            {todayBatches.length > 0 ? (
              <SelectGroup>
                <SelectLabel>Today's classes</SelectLabel>
                {todayBatches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {label(b)}
                  </SelectItem>
                ))}
              </SelectGroup>
            ) : null}
            {otherBatches.length > 0 ? (
              <SelectGroup>
                <SelectLabel>Not scheduled this day</SelectLabel>
                {otherBatches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {label(b)}
                  </SelectItem>
                ))}
              </SelectGroup>
            ) : null}
          </SelectContent>
        </Select>
        <Input
          type="date"
          className="h-9 w-full sm:w-[160px]"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <Button
          variant="outline"
          onClick={() =>
            setMarks(Object.fromEntries(roster.map((s) => [s.id, "present" as const])))
          }
        >
          All present
        </Button>
        <Button
          className="ml-auto gap-1.5"
          disabled={!batchId || !roster.some((s) => merged[s.id]) || save.isPending}
          onClick={() => save.mutate()}
        >
          <Save className="h-4 w-4" /> Save
        </Button>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        {roster.length} students · {presentCount} present ·{" "}
        {roster.filter((s) => merged[s.id] === "absent").length} absent ·{" "}
        {roster.filter((s) => !merged[s.id]).length} unmarked
      </p>

      <div className="mt-3 space-y-2">
        {roster.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            {batches.length === 0
              ? "No batches assigned to you in the timetable yet."
              : "No students in this batch yet."}
          </p>
        )}
        {roster.map((s) => {
          const st = merged[s.id];
          return (
            <div
              key={s.id}
              className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{s.full_name}</p>
                <p className="text-xs text-muted-foreground">{s.admission_no}</p>
              </div>
              <div className="flex gap-1">
                <Button
                  size="icon"
                  variant={st === "present" ? "default" : "outline"}
                  onClick={() => setMarks((m) => ({ ...m, [s.id]: "present" }))}
                  title="Present"
                >
                  <Check className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant={st === "absent" ? "destructive" : "outline"}
                  onClick={() => setMarks((m) => ({ ...m, [s.id]: "absent" }))}
                  title="Absent"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
