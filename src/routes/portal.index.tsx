import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { attendanceStats, feeStats, portalApi } from "@/lib/api/portal";
import { usePortalStudent, StatTile, PortalCard } from "@/components/portal/portal-shell";
import { formatDate } from "@/lib/dates";


export const Route = createFileRoute("/portal/")({
  head: () => ({
    meta: [
      { title: "My Progress — Academix Portal" },
      {
        name: "description",
        content: "Attendance, latest test score, fee dues and today's classes at a glance.",
      },
      { property: "og:title", content: "My Progress — Academix Portal" },
      {
        property: "og:description",
        content: "A student's attendance, marks and fees in one view.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PortalHome,
});

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function PortalHome() {
  const { student, isLoading } = usePortalStudent();
  const id = student?.id;

  const attendance = useQuery({
    queryKey: ["portal-attendance", id],
    queryFn: () => portalApi.attendance(id!),
    enabled: !!id,
  });
  const results = useQuery({
    queryKey: ["portal-results", id],
    queryFn: () => portalApi.results(id!),
    enabled: !!id,
  });
  const fees = useQuery({
    queryKey: ["portal-fees", id],
    queryFn: () => portalApi.fees(id!),
    enabled: !!id,
  });
  const slots = useQuery({
    queryKey: ["portal-timetable", student?.id],
    queryFn: () => portalApi.timetable(student?.id ?? null),
    enabled: !!student,
  });
  const todayIso = new Date().toISOString().slice(0, 10);
  const changes = useQuery({
    queryKey: ["portal-day-changes", student?.id, todayIso],
    queryFn: () => portalApi.dayChanges(student?.id ?? null, todayIso, todayIso),
    enabled: !!student,
  });
  const publishedAt = useQuery({
    queryKey: ["portal-tt-published", student?.id],
    queryFn: () => portalApi.timetablePublishedAt(student?.id ?? null),
    enabled: !!student,
  });
  const tests = useQuery({
    queryKey: ["portal-upcoming-tests", student?.id],
    queryFn: () => portalApi.upcomingTests(student?.id ?? null),
    enabled: !!student,
  });


  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!student)
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
        <p className="text-sm font-medium">No student linked to this login yet</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Please contact the institute office so they can link your account.
        </p>
      </div>
    );

  const att = attendanceStats(attendance.data ?? []);
  const fee = feeStats(fees.data ?? []);
  const rows = results.data ?? [];
  const last = rows[rows.length - 1];
  const todayIdx = new Date().getDay();
  const dayChanges = changes.data ?? [];
  const bySlot = new Map(dayChanges.filter((c) => c.slot_id).map((c) => [c.slot_id as string, c]));
  // Daily timetable: last week's slots for this weekday stay hidden until today's Publish.
  const pubIso = publishedAt.data ? localIso(new Date(publishedAt.data)) : null;
  const publishedToday = pubIso === localIso(new Date());
  const regular = (publishedToday ? (slots.data ?? []) : [])
    .filter((s) => s.day_of_week === todayIdx)
    .map((s) => {
      const c = bySlot.get(s.id);
      return {
        id: s.id,
        subject: c?.subject || s.subject || kindLabel((s as { kind?: string }).kind) || "Class",
        kind: (s as { kind?: string }).kind ?? "class",
        teacher: s.faculty?.full_name ?? null,
        room: c?.room_ref?.name ?? s.room ?? null,
        start: (c?.start_time ?? s.start_time)?.slice(0, 5) ?? "",
        end: (c?.end_time ?? s.end_time)?.slice(0, 5) ?? "",
        tag:
          c?.kind === "cancelled"
            ? "Cancelled"
            : c
              ? "Time changed"
              : kindLabel((s as { kind?: string }).kind),
        note: c?.note ?? null,
        cancelled: c?.kind === "cancelled",
      };
    });
  const extra = dayChanges
    .filter((c) => c.kind === "extra")
    .map((c) => ({
      id: c.id,
      subject: c.subject || "Extra class",
      kind: "class",
      teacher: null as string | null,
      room: c.room_ref?.name ?? null,
      start: c.start_time?.slice(0, 5) ?? "",
      end: c.end_time?.slice(0, 5) ?? "",
      tag: "Extra class",
      note: c.note,
      cancelled: false,
    }));
  const today = [...regular, ...extra].sort((a, b) => a.start.localeCompare(b.start));
  const upcoming = tests.data ?? [];


  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{student.full_name}</h1>
        <p className="text-sm text-muted-foreground">
          {student.batch?.name ?? "No batch assigned"} · {student.class ?? "—"} ·{" "}
          {student.admission_no}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Attendance"
          value={`${att.pct}%`}
          sub={`${att.present + att.late}/${att.total} classes`}
          tone={att.pct >= 75 ? "success" : "warning"}
        />
        <StatTile
          label="Last test"
          value={last?.test ? `${last.marks ?? "—"}/${last.test.max_marks}` : "—"}
          sub={last?.test?.title ?? "No tests yet"}
        />
        <StatTile
          label="Fees pending"
          value={inr(fee.due)}
          sub={fee.due > 0 ? "Payable at the office or by UPI" : "Nothing pending"}
          tone={fee.due > 0 ? "warning" : "success"}
        />
        <StatTile label="Classes today" value={String(today.length)} sub={DAYS[todayIdx]} />
      </div>

      <PortalCard
        title={`Today · ${DAYS[todayIdx]}`}
        action={
          <Link to="/portal/timetable" className="text-xs text-primary hover:underline">
            Full week
          </Link>
        }
      >
        {today.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {publishedAt.isLoading
              ? "Loading…"
              : publishedToday
                ? "Batch off today."
                : "Today's timetable will be updated soon."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {today.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className={`font-medium ${s.cancelled ? "line-through" : ""}`}>
                    {s.subject}
                    {s.tag && (
                      <span
                        className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          s.cancelled
                            ? "bg-destructive/10 text-destructive"
                            : "bg-primary/10 text-primary"
                        }`}
                      >
                        {s.tag}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {s.teacher ?? "—"}
                    {s.room ? ` · Room ${s.room}` : ""}
                    {s.note ? ` · ${s.note}` : ""}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {s.start}–{s.end}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PortalCard>

      <PortalCard title="Upcoming tests">
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tests scheduled yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {upcoming.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{t.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.subject ?? t.type} · {t.batch?.name ?? "—"} · Max {t.max_marks}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-medium">{formatDate(t.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </PortalCard>


      <PortalCard
        title="Recent tests"
        action={
          <Link to="/portal/progress" className="text-xs text-primary hover:underline">
            See progress
          </Link>
        }
      >
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No test results published yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows
              .slice(-4)
              .reverse()
              .map((r) => (
                <li key={r.id} className="flex items-center justify-between py-2 text-sm">
                  <div>
                    <p className="font-medium">{r.test?.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.test?.subject ?? "—"} · {r.test?.date}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold">
                    {r.marks ?? "—"}/{r.test?.max_marks}
                  </span>
                </li>
              ))}
          </ul>
        )}
      </PortalCard>
    </div>
  );
}

function localIso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function kindLabel(kind?: string | null) {
  return kind === "test" ? "Test" : kind === "self_study" ? "Self-study" : null;
}
