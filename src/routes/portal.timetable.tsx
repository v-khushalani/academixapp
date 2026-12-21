import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { portalApi } from "@/lib/api/portal";
import { usePortalStudent, PortalCard } from "@/components/portal/portal-shell";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatTime12 } from "@/lib/time";
import { formatDate, todayISO } from "@/lib/dates";
import { offsetDate, timetableState } from "@/lib/timetable/dates";

export const Route = createFileRoute("/portal/timetable")({
  head: () => ({ meta: [
    { title: "Timetable — Academix Portal" },
    { name: "description", content: "Published classes for a specific date, with subject, teacher, room and timing." },
    { property: "og:title", content: "Timetable — Academix Portal" },
    { property: "og:description", content: "Date-wise class schedules and history for your batch." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: PortalTimetable,
});

function PortalTimetable() {
  const { student } = usePortalStudent();
  const [date, setDate] = useState(todayISO());
  const slots = useQuery({
    queryKey: ["portal-timetable", student?.id, date],
    queryFn: () => portalApi.timetable(student?.id ?? null, date, date),
    enabled: !!student, refetchInterval: 30000,
  });
  const publication = useQuery({
    queryKey: ["portal-tt-published", student?.id, date],
    queryFn: () => portalApi.timetablePublishedAt(student?.id ?? null, date),
    enabled: !!student, refetchInterval: 30000,
  });
  const changes = useQuery({
    queryKey: ["portal-day-changes", student?.id, date],
    queryFn: () => portalApi.dayChanges(student?.id ?? null, date, date),
    enabled: !!student, refetchInterval: 30000,
  });
  if (!student) return <p className="text-sm text-muted-foreground">No student linked.</p>;
  const rows = slots.data ?? [];
  const published = !!publication.data;
  const state = timetableState(published, rows.length);
  const dayChanges = published ? (changes.data ?? []).filter((c) => !!c.published_at) : [];
  const bySlot = new Map(dayChanges.filter((c) => c.slot_id).map((c) => [c.slot_id, c]));
  const extras = dayChanges.filter((c) => c.kind === "extra");
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">Timetable</h1>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setDate(offsetDate(date, -1))}>Previous date</Button>
        <Input type="date" aria-label="Timetable date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
        <Button size="sm" variant="outline" onClick={() => setDate(offsetDate(date, 1))}>Next date</Button>
        <Button size="sm" variant="outline" onClick={() => setDate(todayISO())}>Today</Button>
      </div>
      <PortalCard title={formatDate(date)}>
        {slots.isLoading || publication.isLoading || changes.isLoading ? <p className="text-sm text-muted-foreground">Loading timetable…</p>
          : slots.isError || publication.isError || changes.isError ? <p className="text-sm text-destructive">Could not load the timetable. Please try again.</p>
          : state === "pending" ? <p className="text-sm text-muted-foreground">{date === todayISO() ? "Today's timetable will be updated soon." : "Timetable not published for this date."}</p>
          : state === "off" && !extras.length ? <p className="text-sm text-muted-foreground">{date === todayISO() ? "Batch off today." : "Batch off on this date."}</p>
          : <ul className="divide-y divide-border">
            {rows.map((s) => {
              const c = bySlot.get(s.id);
              return <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className={`text-sm font-medium ${c?.kind === "cancelled" ? "line-through" : ""}`}>{c?.subject || s.subject || "Class"}
                    {c && <span className="ml-2 text-xs text-muted-foreground">{c.kind === "cancelled" ? "Cancelled" : "Changed"}</span>}
                    {s.kind !== "class" && <span className="ml-2 text-xs text-muted-foreground">{s.kind === "test" ? "Test" : "Self-study"}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{s.batch?.name} · {s.faculty?.full_name ?? "—"} · {c?.room_ref?.name ?? s.room_ref?.name ?? s.room ?? "—"}</p>
                  {c?.note && <p className="text-xs text-muted-foreground">{c.note}</p>}
                </div>
                <span className="shrink-0 text-xs font-medium text-muted-foreground">{formatTime12(c?.start_time ?? s.start_time)} – {formatTime12(c?.end_time ?? s.end_time)}</span>
              </li>;
            })}
            {extras.map((c) => <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
              <div><p className="text-sm font-medium">{c.subject || "Extra class"} · Extra class</p><p className="text-xs text-muted-foreground">{c.room_ref?.name ?? "—"}{c.note ? ` · ${c.note}` : ""}</p></div>
              <span className="text-xs">{formatTime12(c.start_time ?? "")} – {formatTime12(c.end_time ?? "")}</span>
            </li>)}
          </ul>}
      </PortalCard>
    </div>
  );
}
