import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CopyPlus, Eraser, GripVertical, Image, Plus, Send, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, PageBody } from "@/components/app/page-header";
import { ClassTimetable } from "@/components/app/timetable/class-timetable";
import { PeriodGrid, type GridCell } from "@/components/app/timetable/period-grid";
import {
  TimetableDragProvider,
  dragChipProps,
  useTimetableDrag,
  type DragPayload,
  type DropTarget,
} from "@/components/app/timetable/drag";
import { TeacherDaySheet } from "@/components/app/timetable/teacher-day-sheet";
import { DayChanges } from "@/components/app/timetable/day-changes";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/app/field";
import { TimetableSlotDialog } from "@/components/app/timetable-slot-dialog";
import {
  batchesApi,
  facultyApi,
  roomsApi,
  studentsApi,
  timetableApi,
  type TimetableSlot,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { syllabusApi } from "@/lib/api/syllabus";
import { can } from "@/lib/rbac";
import { getInstitute, DEFAULT_SHIFTS, type Shifts } from "@/lib/academy-settings";
import { toMinutes, toHHMM } from "@/lib/time";
import { formatTime12 } from "@/lib/time";
import {
  buildBands,
  conflictReason,
  findConflicts,
  reconcile,
  roomLabel,
  type Band,
  type SlotRow,
} from "@/lib/timetable/conflicts";
import { todayISO, formatDate } from "@/lib/dates";
import { offsetDate, dateWeekday } from "@/lib/timetable/dates";
import { shareTableAsImage } from "@/lib/timetable/share-image";

export const Route = createFileRoute("/app/timetable")({
  head: () => ({
    meta: [
      { title: "Timetable — Academix" },
      {
        name: "description",
        content:
          "Plan and publish classes for a specific date. Copy schedules and review dated history.",
      },
      { property: "og:title", content: "Timetable — Academix" },
      {
        property: "og:description",
        content: "Date-specific schedules, teacher sheets and class history.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TimetablePage,
});

const DAY_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_ORDER = [1, 2, 3, 4, 5, 6];
const UNASSIGNED = "__none__";

type Mode = "plan" | "day" | "today" | "class";
const MODE_LABEL: Record<Mode, string> = {
  plan: "Date plan",
  day: "Day changes",
  today: "Teacher sheet",
  class: "Class timetable",
};


function TimetablePage() {
  const qc = useQueryClient();
  const { roles } = useAuth();
  const [mode, setMode] = useState<Mode>("plan");
  const [date, setDate] = useState(todayISO());
  const canWrite = can("batch:write", roles) && date >= todayISO();
  const day = dateWeekday(date);
  const [copyFrom, setCopyFrom] = useState(offsetDate(todayISO(), -7));
  const [copyTo, setCopyTo] = useState(offsetDate(todayISO(), 1));

  const { data: slots = [], isLoading } = useQuery({
    queryKey: ["timetable", date],
    queryFn: () => timetableApi.list(date) as Promise<SlotRow[]>,
  });
  const { data: batches = [] } = useQuery({
    queryKey: ["batches"],
    queryFn: () => batchesApi.list(),
  });
  const { data: faculty = [] } = useQuery({
    queryKey: ["faculty-directory"],
    queryFn: () => facultyApi.directory(),
  });
  const { data: rooms = [] } = useQuery({ queryKey: ["rooms"], queryFn: () => roomsApi.list() });
  const { data: students = [] } = useQuery({
    queryKey: ["students"],
    queryFn: () => studentsApi.list(),
  });
  // Subjects are whatever teachers/office typed into the syllabus — no separate master list.
  const { data: syllabusChapters = [] } = useQuery({
    queryKey: ["syllabus"],
    queryFn: () => syllabusApi.chapters(),
  });

  const strength = useMemo(() => {
    const m = new Map<string, number>();
    students.forEach((s) => s.batch_id && m.set(s.batch_id, (m.get(s.batch_id) ?? 0) + 1));
    return m;
  }, [students]);

  const subjectNames = useMemo(() => {
    const set = new Set<string>();
    syllabusChapters.forEach((c) => c.subject && set.add(c.subject));
    slots.forEach((s) => s.subject && set.add(s.subject));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [syllabusChapters, slots]);

  // shift windows come from Settings — the grid is fixed, only the content changes
  const shifts: Shifts = useMemo(() => getInstitute().shifts ?? DEFAULT_SHIFTS, []);
  const [shiftKey, setShiftKey] = useState<"morning" | "evening">(() =>
    new Date().getHours() < 12 ? "morning" : "evening",
  );
  const shift = shifts[shiftKey];
  const bands = useMemo(
    () => buildBands(shift.start, shift.end, shift.period),
    [shift.start, shift.end, shift.period],
  );

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TimetableSlot | null>(null);
  const [presets, setPresets] = useState<{
    day: number;
    start?: string;
    end?: string;
    roomId?: string;
  }>({ day: 1 });

  const createMut = useMutation({
    mutationFn: (input: Parameters<typeof timetableApi.create>[0]) => timetableApi.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["timetable"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const updateMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<TimetableSlot> }) =>
      timetableApi.update(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["timetable"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const removeMut = useMutation({
    mutationFn: (id: string) => timetableApi.remove(id),
    onSuccess: () => {
      toast.success("Class removed");
      qc.invalidateQueries({ queryKey: ["timetable"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { clashes, badIds } = useMemo(() => reconcile(slots), [slots]);

  // Draft vs what teachers/students currently see.
  const { data: published = [] } = useQuery({
    queryKey: ["timetable-published", date],
    queryFn: async () => {
      const { data, error } = await supabase.from("timetable_published").select("*").eq("date", date);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: publishedDay } = useQuery({
    queryKey: ["timetable-publish-day", date],
    queryFn: async () => {
      const { data, error } = await supabase.from("timetable_publish_days").select("*").eq("date", date).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const { data: pendingChanges = 0 } = useQuery({
    queryKey: ["day-changes", "pending", date],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("timetable_changes")
        .select("id", { count: "exact", head: true })
        .eq("date", date)
        .is("published_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const unpublished = useMemo(() => {
    if (pendingChanges > 0) return true;
    const sig = (s: {
      id: string;
      batch_id: string | null;
      faculty_id: string | null;
      room_id: string | null;
      subject: string | null;
      day_of_week: number;
      start_time: string;
      end_time: string;
    }) =>
      [s.id, s.batch_id, s.faculty_id, s.room_id, s.subject ?? "", s.day_of_week, s.start_time.slice(0, 5), s.end_time.slice(0, 5)].join("|");
    const a = new Set(slots.map(sig));
    const b = new Set(published.map(sig));
    if (a.size !== b.size) return true;
    for (const x of a) if (!b.has(x)) return true;
    return false;
  }, [slots, published, pendingChanges]);
  const publishMut = useMutation({
    mutationFn: async () => {

      if (
        !slots.length &&
        !window.confirm(`No classes on ${formatDate(date)}. Publish this date as a day off?`)
      ) {
        return false;
      }
      const { error } = await supabase.rpc("publish_timetable", { _date: date });
      if (error) throw error;
      return true;
    },
    onSuccess: (done) => {
      if (!done) return;
      toast.success("Timetable published — teachers, students and parents notified");
      qc.invalidateQueries({ queryKey: ["timetable-published"] });
      qc.invalidateQueries({ queryKey: ["timetable-publish-day"] });
      qc.invalidateQueries({ queryKey: ["portal-timetable"] });
      qc.invalidateQueries({ queryKey: ["portal-tt-published"] });
      qc.invalidateQueries({ queryKey: ["my-slots"] });
      qc.invalidateQueries({ queryKey: ["attendance-day-status"] });
      qc.invalidateQueries({ queryKey: ["day-changes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [confirmClear, setConfirmClear] = useState(false);
  const clearMut = useMutation({
    mutationFn: async () => {
      const ids = slots.filter((s) => s.date === date).map((s) => s.id);
      if (!ids.length) return;
      const { error } = await supabase.from("timetable_slots").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      setConfirmClear(false);
      toast.success("Day cleared — other days untouched. Press Publish to show it to everyone");
      qc.invalidateQueries({ queryKey: ["timetable"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const columns = useMemo(() => {
    const cols = rooms.map((r) => ({ id: r.id, label: r.name, sub: `${r.capacity} seats` }));
    return cols.length
      ? cols
      : [{ id: UNASSIGNED, label: "Classroom 1", sub: "add rooms in Settings" }];
  }, [rooms]);

  const daySlots = slots;

  function slotAt(colId: string, band: Band, list: SlotRow[]) {
    return list.find(
      (s) =>
        (s.room_id ?? UNASSIGNED) === colId && s.start_time.slice(0, 5) === band.start.slice(0, 5),
    );
  }

  function cellOf(list: SlotRow[]) {
    return (colId: string, band: Band): GridCell | null => {
      const s = slotAt(colId, band, list);
      if (!s) return null;
      return {
        id: s.id,
        title: s.batch?.name ?? "Batch?",
        subject: s.subject,
        person: s.faculty?.full_name ?? "No teacher",
        clash: badIds.has(s.id),
        warn: !s.faculty_id || !s.subject,
      };
    };
  }

  async function dropOnCell(colId: string, bandStart: string, p: DragPayload) {
    if (!canWrite) return;
    const band = bands.find((b) => b.start === bandStart);
    if (!band) return;
    if (p.slotId) {
      const moving = slots.find((s) => s.id === p.slotId);
      if (!moving) return;
      const moved = {
        ...moving,
        date,
        day_of_week: day,
        start_time: `${band.start}:00`,
        end_time: `${toHHMM(toMinutes(band.end))}:00`,
        room_id: colId === UNASSIGNED ? null : colId,
        room: colId === UNASSIGNED ? null : (rooms.find((r) => r.id === colId)?.name ?? null),
      };
      if (
        findConflicts(
          moved,
          slots.filter((s) => s.id !== moving.id),
        ).length
      ) {
        toast.error("That period is already booked for this batch, teacher or room.");
        return;
      }
      updateMut.mutate({
        id: moving.id,
        patch: {
          date: moved.date,
          day_of_week: moved.day_of_week,
          start_time: moved.start_time,
          end_time: moved.end_time,
          room_id: moved.room_id,
          room: moved.room,
        },
      });
      toast.success("Class moved");
      return;
    }
    if (!p.batchId) {
      toast.info("Drop a batch on an empty period first, then the teacher and subject.");
      return;
    }
    const candidate = {
      date,
        day_of_week: day,
      start_time: `${band.start}:00`,
      end_time: `${toHHMM(toMinutes(band.end))}:00`,
      batch_id: p.batchId,
      faculty_id: null,
      subject: null,
      room_id: colId === UNASSIGNED ? null : colId,
      room: colId === UNASSIGNED ? null : (rooms.find((r) => r.id === colId)?.name ?? null),
    };
    const conflicts = findConflicts(candidate, slots);
    if (conflicts.length) {
      const why = conflicts
        .map((c) => conflictReason(candidate, c))
        .filter(Boolean)
        .join("; ");
      toast.error(`Already booked (${why || "same day & time"}).`);
      return;
    }
    await createMut.mutateAsync(candidate);
    toast.success("Batch placed — now drop a teacher and a subject on it");
  }

  function dropOnCard(cellId: string, p: DragPayload) {
    if (!canWrite) return;
    const slot = slots.find((s) => s.id === cellId);
    if (!slot) return;
    if (p.slotId) return;
    if (p.subject) {
      updateMut.mutate({ id: slot.id, patch: { subject: p.subject } });
      toast.success(`${p.subject} assigned`);
      return;
    }
    if (p.facultyId) {
      if (findConflicts({ ...slot, faculty_id: p.facultyId }, slots).length) {
        toast.error("That teacher already has a class at this time.");
        return;
      }
      updateMut.mutate({ id: slot.id, patch: { faculty_id: p.facultyId } });
      toast.success("Teacher assigned");
      return;
    }
    if (p.batchId) {
      if (findConflicts({ ...slot, batch_id: p.batchId }, slots).length) {
        toast.error("That batch already has a class at this time.");
        return;
      }
      updateMut.mutate({ id: slot.id, patch: { batch_id: p.batchId } });
      toast.success("Batch changed");
    }
  }

  function dropOnRoom(roomId: string, p: DragPayload) {
    if (!canWrite) return;
    if (!p.facultyId) {
      if (p.batchId || p.subject) toast.info("Only a teacher can be dropped on a room name.");
      return;
    }
    const sameRoom = daySlots.filter((s) => (s.room_id ?? UNASSIGNED) === roomId);
    if (!sameRoom.length) {
      toast.info("This room has no classes on this day yet.");
      return;
    }
    const others = slots.filter((s) => !sameRoom.some((r) => r.id === s.id));
    let done = 0;
    let skipped = 0;
    for (const s of sameRoom) {
      if (findConflicts({ ...s, faculty_id: p.facultyId }, others).length) {
        skipped += 1;
        continue;
      }
      updateMut.mutate({ id: s.id, patch: { faculty_id: p.facultyId } });
      done += 1;
    }
    if (done)
      toast.success(
        `Teacher assigned to ${done} class(es) in this room${skipped ? ` · ${skipped} skipped (teacher busy)` : ""}`,
      );
    else toast.error("That teacher already has classes at these times.");
  }

  function handleDrop(payload: DragPayload, target: DropTarget) {
    if ("rail" in target) {
      if (!canWrite || !payload.slotId) return;
      removeMut.mutate(payload.slotId);
      return;
    }
    if ("roomId" in target) dropOnRoom(target.roomId, payload);
    else if ("cardId" in target) dropOnCard(target.cardId, payload);
    else void dropOnCell(target.colId, target.bandStart, payload);
  }

  const planRef = useRef<HTMLDivElement>(null);

  /** batches already sitting on today's board — they leave the rail until asked back */
  const placedBatchIds = useMemo(
    () => new Set(daySlots.map((s) => s.batch_id).filter(Boolean) as string[]),
    [daySlots],
  );

  const [editRoom, setEditRoom] = useState<{ id: string; name: string; capacity: number } | null>(
    null,
  );
  const roomMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { name: string; capacity: number } }) =>
      roomsApi.update(id, patch),
    onSuccess: () => {
      toast.success("Classroom updated");
      setEditRoom(null);
      qc.invalidateQueries({ queryKey: ["rooms"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const copyMut = useMutation({
    mutationFn: async ({ from, to }: { from: string; to: string }) => {
      if (from === to) throw new Error("Choose two different dates");
      const source = await timetableApi.list(from);
      if (!source.length) throw new Error("No classes on the source date");
      const existing = await timetableApi.list(to) as SlotRow[];
      const candidates: Parameters<typeof timetableApi.create>[0][] = [];
      for (const s of source) {
        const candidate = {
          date: to, day_of_week: dateWeekday(to), kind: s.kind,
          start_time: s.start_time, end_time: s.end_time,
          batch_id: s.batch_id, faculty_id: s.faculty_id, subject: s.subject,
          room_id: s.room_id, room: s.room,
        };
        if (existing.some((x) => x.batch_id === s.batch_id && x.start_time === s.start_time && x.end_time === s.end_time && x.subject === s.subject && x.faculty_id === s.faculty_id && x.room_id === s.room_id && x.kind === s.kind)) continue;
        if (findConflicts(candidate, existing).length) throw new Error("Copy conflicts with classes already on the destination date. Nothing was copied.");
        candidates.push(candidate);
        existing.push({ ...s, ...candidate, id: `copy-${candidates.length}` });
      }
      // One insert: a failed copy cannot leave half a schedule behind.
      if (candidates.length) {
        const { error } = await supabase.from("timetable_slots").insert(candidates);
        if (error) throw error;
      }
      return { made: candidates.length, to };
    },
    onSuccess: ({ made, to }) => {
      qc.invalidateQueries({ queryKey: ["timetable"] });
      setDate(to);
      toast.success(made ? `${made} classes copied to ${formatDate(to)} — draft only` : "These classes are already on that date");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function sharePlanImage() {
    const res = await shareTableAsImage(
      planRef.current,
      `timetable-${date}`,
      `${getInstitute().name || "Academy"} — ${formatDate(date)} timetable`,
    );
    if (res === "failed") toast.error("Could not create the image. Try again.");
    else if (res === "copied")
      toast.success("Image copied — paste it in the WhatsApp chat with Ctrl+V");
  }

  return (
    <>
      <PageHeader
        title="Timetable"
        
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <>
                <span
                  className={`text-[11px] font-medium ${unpublished ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {!publishedDay ? "Not published" : unpublished ? "Unpublished changes" : "Published"}
                </span>
                <Button
                  size="sm"
                  className="gap-1.5"
                  disabled={(!unpublished && !!publishedDay) || publishMut.isPending || isLoading}
                  onClick={() => publishMut.mutate()}
                >
                  <Send className="h-4 w-4" />
                  {publishMut.isPending ? "Publishing…" : slots.length ? "Publish date" : "Mark day off"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={!daySlots.length || clearMut.isPending}
                  onClick={() => setConfirmClear(true)}
                >
                  <Eraser className="h-4 w-4" />
                  Clear day
                </Button>
                <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Clear this day only?</DialogTitle>
                    </DialogHeader>
                    <p className="text-sm text-muted-foreground">
                      {daySlots.length} class{daySlots.length === 1 ? "" : "es"} on the selected day
                      will be removed from the draft. Other days and past records stay unchanged.
                    </p>
                    <DialogFooter>
                      <Button variant="outline" onClick={() => setConfirmClear(false)}>
                        Keep it
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={clearMut.isPending}
                        onClick={() => clearMut.mutate()}
                      >
                        {clearMut.isPending ? "Clearing…" : "Clear day"}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </>
            )}
            {mode === "plan" && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={sharePlanImage}>
                <Image className="h-4 w-4" />
                Share as image
              </Button>
            )}
          </div>
        }
      />
      <PageBody>
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2">
          <Button size="sm" variant="outline" onClick={() => setDate(offsetDate(date, -1))}>Previous date</Button>
          <Input aria-label="Timetable date" type="date" className="w-40" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <Button size="sm" variant="outline" onClick={() => setDate(offsetDate(date, 1))}>Next date</Button>
          <Button size="sm" variant="outline" onClick={() => setDate(todayISO())}>Today</Button>
          <span className="text-xs text-muted-foreground">{DAY_FULL[day]} · {formatDate(date)}</span>
        </div>
        {publishedDay && date < todayISO() && <p className="mb-3 text-sm text-muted-foreground">Published history · {formatDate(date)} · {publishedDay.class_count} classes</p>}

        <div className="mb-4 inline-flex flex-wrap rounded-md border border-border bg-muted/40 p-0.5">
          {(Object.keys(MODE_LABEL) as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === m
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>

        {mode === "today" && (
          <TeacherDaySheet
            slots={slots}
            faculty={faculty}
            dayLabel={formatDate(date)}
          />
        )}

        {mode === "day" && (
          <DayChanges
            slots={slots}
            faculty={faculty.map((f) => ({ id: f.id, full_name: f.full_name }))}
            rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            batches={batches.map((b) => ({ id: b.id, name: b.name }))}
            canWrite={canWrite}
            date={date}
          />
        )}

        {mode === "class" && <ClassTimetable slots={slots} batches={batches} date={date} />}


        {mode === "plan" && (
          <>
            {/* day + shift */}
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2">
              <div className="inline-flex rounded-md border border-border p-0.5">
                {(["morning", "evening"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setShiftKey(k)}
                    className={`rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      shiftKey === k
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>

              {canWrite && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" disabled={copyMut.isPending} onClick={() => copyMut.mutate({ from: offsetDate(date, -1), to: date })}>Copy yesterday</Button>
                  <Button size="sm" variant="outline" disabled={copyMut.isPending} onClick={() => copyMut.mutate({ from: offsetDate(date, -7), to: date })}>Copy last week</Button>
                  <Input aria-label="Copy from date" type="date" className="w-40" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} />
                  <Button size="sm" variant="outline" disabled={copyMut.isPending || !copyFrom || copyFrom === date} onClick={() => copyMut.mutate({ from: copyFrom, to: date })}>Copy from date</Button>
                  <Input aria-label="Copy to date" type="date" className="w-40" value={copyTo} onChange={(e) => setCopyTo(e.target.value)} />
                  <Button size="sm" variant="outline" disabled={copyMut.isPending || !slots.length || !copyTo || copyTo === date} onClick={() => copyMut.mutate({ from: date, to: copyTo })}><CopyPlus className="mr-1 h-4 w-4" />Copy to date</Button>
                  <Button size="sm" onClick={() => { setEditing(null); setPresets({ day }); setDialogOpen(true); }}>Add class</Button>
                </div>
              )}
            </div>

            {clashes.length > 0 && (
              <div className="mb-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                <p className="flex items-center gap-2 text-xs font-semibold text-destructive">
                  <AlertTriangle className="h-4 w-4" />
                  {clashes.length} clash(es) to fix
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                  {clashes.slice(0, 4).map((c) => (
                    <li key={c.key}>
                      {DAY_LABEL[c.day]} — {c.kind} {c.who} is in two classes at once
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <TimetableDragProvider onDrop={handleDrop}>
              <div className="flex flex-col gap-3 lg:flex-row">
                {canWrite && (
                  <PlanRail
                    batches={batches.map((b) => ({ id: b.id, name: b.name }))}
                    faculty={faculty.map((f) => ({ id: f.id, name: f.full_name }))}
                    subjects={subjectNames}
                    strength={strength}
                    placed={placedBatchIds}
                  />
                )}
                <div className="min-w-0 flex-1">
                  {isLoading ? (
                    <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                      Loading timetable…
                    </div>
                  ) : (
                    <>
                      <div className="hidden md:block">
                        <PeriodGrid
                          innerRef={planRef}
                          columns={columns}
                          bands={bands}
                          cell={cellOf(daySlots)}
                          canWrite={canWrite}
                          onDelete={(id) => removeMut.mutate(id)}
                          cardDrag={(item) => ({ slotId: item.id, label: item.title })}
                          onEditCol={(colId) => {
                            const r = rooms.find((x) => x.id === colId);
                            if (!r) {
                              toast.info("Add classrooms in Settings → Classrooms & timings");
                              return;
                            }
                            setEditRoom({ id: r.id, name: r.name, capacity: r.capacity });
                          }}
                          onCellClick={(colId, band) => {
                            setEditing(null);
                            setPresets({
                              day,
                              start: band.start,
                              end: band.end,
                              roomId: colId === UNASSIGNED ? undefined : colId,
                            });
                            setDialogOpen(true);
                          }}
                          caption={
                            <p className="border-b border-border bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                              {formatDate(date)} · {DAY_FULL[day]}
                            </p>
                          }
                        />
                      </div>
                      <div className="space-y-2 md:hidden">
                        {bands.map((b) => {
                          const rows = columns
                            .map((c) => ({ col: c, s: slotAt(c.id, b, daySlots) }))
                            .filter((r) => r.s);
                          return (
                            <div
                              key={b.start}
                              className="rounded-lg border border-border bg-card p-3"
                            >
                              <p className="text-xs font-semibold">
                                {formatTime12(b.start)} – {formatTime12(b.end)}
                              </p>
                              {rows.length === 0 ? (
                                <p className="mt-1 text-[11px] text-muted-foreground">Free</p>
                              ) : (
                                rows.map(({ col, s }) => (
                                  <button
                                    key={col.id}
                                    type="button"
                                    onClick={() => {
                                      if (!canWrite || !s) return;
                                      setEditing(s);
                                      setPresets({ day });
                                      setDialogOpen(true);
                                    }}
                                    className="mt-1.5 block w-full rounded-md bg-primary/10 px-2 py-1.5 text-left"
                                  >
                                    <p className="text-xs font-medium">
                                      {s!.batch?.name ?? "Batch?"} · {s!.subject ?? "Subject?"}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                      {s!.faculty?.full_name ?? "No teacher"} ·{" "}
                                      {roomLabel(s!) ?? col.label}
                                    </p>
                                  </button>
                                ))
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </TimetableDragProvider>
          </>
        )}
      </PageBody>
      <TimetableSlotDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        slot={editing}
        defaultDay={presets.day}
        defaultDate={date}
        defaultStart={presets.start}
        defaultEnd={presets.end}
        defaultRoomId={presets.roomId}
      />
      <Dialog open={Boolean(editRoom)} onOpenChange={(v) => !v && setEditRoom(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Classroom</DialogTitle>
          </DialogHeader>
          {editRoom && (
            <div className="space-y-3">
              <Field label="Room name">
                <Input
                  value={editRoom.name}
                  onChange={(e) => setEditRoom({ ...editRoom, name: e.target.value })}
                />
              </Field>
              <Field label="Seats">
                <Input
                  type="number"
                  min={1}
                  value={editRoom.capacity}
                  onChange={(e) =>
                    setEditRoom({ ...editRoom, capacity: Number(e.target.value) || 0 })
                  }
                />
              </Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setEditRoom(null)}>
                  Cancel
                </Button>
                <Button
                  disabled={roomMut.isPending || !editRoom.name.trim()}
                  onClick={() =>
                    roomMut.mutate({
                      id: editRoom.id,
                      patch: { name: editRoom.name.trim(), capacity: editRoom.capacity },
                    })
                  }
                >
                  Save
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Step rail: batches first, then teachers, then subjects — dragged onto the board. */
function PlanRail({
  batches,
  faculty,
  subjects,
  strength,
  placed,
}: {
  batches: { id: string; name: string }[];
  faculty: { id: string; name: string }[];
  subjects: string[];
  strength: Map<string, number>;
  placed: Set<string>;
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  /** a batch can run twice a day — ask for it back and it becomes draggable again */
  const [again, setAgain] = useState<Set<string>>(new Set());
  const dnd = useTimetableDrag();
  const chip = (payload: DragPayload) => dragChipProps(payload, dnd?.begin);

  const tabs = ["1 · Batches", "2 · Teachers", "3 · Subjects"];
  const unassigning = Boolean(dnd?.active?.slotId);

  return (
    <aside
      data-drop-rail="1"
      className={`w-full shrink-0 overflow-hidden rounded-lg border bg-card transition-colors lg:w-64 ${
        unassigning
          ? dnd?.hoverKey === "rail"
            ? "border-destructive bg-destructive/10"
            : "border-dashed border-primary"
          : "border-border"
      }`}
    >
      {unassigning && (
        <p className="bg-destructive/10 px-2.5 py-1.5 text-center text-[11px] font-medium text-destructive">
          Drop here to remove this class from the board
        </p>
      )}
      <div className="grid grid-cols-3 border-b border-border">
        {tabs.map((t, i) => (
          <button
            key={t}
            type="button"
            onClick={() => setStep(i as 0 | 1 | 2)}
            className={`px-1 py-2 text-[11px] font-medium transition-colors ${
              step === i
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="flex max-h-48 flex-wrap content-start gap-1.5 overflow-y-auto overscroll-contain p-2.5 lg:max-h-[min(32rem,calc(100dvh-16rem))]">
        {step === 0 &&
          (batches.length ? (
            batches.map((b) => {
              const done = placed.has(b.id) && !again.has(b.id);
              if (done)
                return (
                  <div
                    key={b.id}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-dashed border-border px-2 py-1.5 text-xs text-muted-foreground"
                  >
                    <span className="truncate line-through">{b.name}</span>
                    <button
                      type="button"
                      title="Add another session for this batch"
                      onClick={() => setAgain((s) => new Set(s).add(b.id))}
                      className="flex shrink-0 items-center gap-0.5 rounded px-1 text-[10px] font-medium text-primary hover:bg-primary/10"
                    >
                      <Plus className="h-3 w-3" />
                      session
                    </button>
                  </div>
                );
              return (
                <div
                  key={b.id}
                  {...chip({ batchId: b.id, label: b.name })}
                  className="inline-flex max-w-full cursor-grab select-none items-center gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-2 py-1.5 text-xs active:cursor-grabbing"
                >
                  <GripVertical className="h-3 w-3 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{b.name}</span>
                  <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground">
                    <Users className="h-3 w-3" />
                    {strength.get(b.id) ?? 0}
                  </span>
                </div>
              );
            })
          ) : (
            <p className="text-[11px] text-muted-foreground">Create a batch first.</p>
          ))}
        {step === 1 &&
          (faculty.length ? (
            faculty.map((f) => (
              <div
                key={f.id}
                {...chip({ facultyId: f.id, label: f.name })}
                className="inline-flex max-w-full cursor-grab select-none items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs active:cursor-grabbing"
              >
                <GripVertical className="h-3 w-3 shrink-0 text-muted-foreground" />
                <span className="truncate">{f.name}</span>
              </div>
            ))
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Invite teachers from the Faculty page.
            </p>
          ))}
        {step === 2 &&
          (subjects.length ? (
            subjects.map((s) => (
              <div
                key={s}
                {...chip({ subject: s, label: s })}
                className="inline-flex cursor-grab select-none rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-medium active:cursor-grabbing"
              >
                {s}
              </div>
            ))
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Subjects appear here once they are used in Syllabus.
            </p>
          ))}
      </div>
    </aside>
  );
}
