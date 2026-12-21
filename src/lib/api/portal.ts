import { todayISO } from "@/lib/dates";
import { offsetDate } from "@/lib/timetable/dates";
import { supabase } from "@/integrations/supabase/client";

export type PortalStudent = {
  id: string;
  full_name: string;
  admission_no: string;
  class: string | null;
  program: string | null;
  stream: string | null;
  batch_id: string | null;
  photo_path: string | null;
  batch?: { id: string; name: string } | null;
};

const PORTAL_COLS =
  "id, full_name, admission_no, class, program, stream, batch_id, photo_path, batch:batches(id,name)";

export const portalApi = {
  /**
   * Only the signed-in person's own record plus the children linked to them.
   * Scoped explicitly so a user who also holds a staff/teacher role never sees
   * other students inside the family portal.
   */
  async myStudents(): Promise<PortalStudent[]> {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) return [];

    const [own, links] = await Promise.all([
      supabase.from("students").select(PORTAL_COLS).eq("user_id", uid).neq("status", "dropped"),
      supabase.from("parent_students").select("student_id").eq("parent_user_id", uid),
    ]);
    if (own.error) throw own.error;
    if (links.error) throw links.error;

    const rows = [...(own.data ?? [])];
    const childIds = (links.data ?? []).map((r) => r.student_id).filter(Boolean);
    if (childIds.length > 0) {
      const kids = await supabase.from("students").select(PORTAL_COLS).in("id", childIds).neq("status", "dropped");
      if (kids.error) throw kids.error;
      rows.push(...(kids.data ?? []));
    }

    const unique = new Map<string, unknown>();
    for (const r of rows) unique.set((r as { id: string }).id, r);
    return (Array.from(unique.values()) as unknown as PortalStudent[]).sort((a, b) =>
      a.full_name.localeCompare(b.full_name),
    );
  },

  async attendance(studentId: string) {
    const { data, error } = await supabase
      .from("attendance")
      .select("id, date, status, remarks, batch_id")
      .eq("student_id", studentId)
      .order("date", { ascending: false });
    if (error) throw error;
    return data ?? [];
  },

  async results(studentId: string) {
    const { data, error } = await supabase
      .from("test_results")
      .select("id, marks, remarks, test:tests(id,title,subject,date,max_marks)")
      .eq("student_id", studentId);
    if (error) throw error;
    return (data ?? []).sort((a, b) =>
      String(a.test?.date ?? "").localeCompare(String(b.test?.date ?? "")),
    );
  },

  async fees(studentId: string) {
    const { data, error } = await supabase
      .from("fees")
      .select("*")
      .eq("student_id", studentId)
      .order("due_date", { ascending: true });
    if (error) throw error;
    return data ?? [];
  },

  /** Batch ids the student sits in — a student can be in more than one batch. */
  async batchIds(studentId: string | null): Promise<string[]> {
    if (!studentId) return [];
    const { data, error } = await supabase.rpc("student_batch_ids", { _student_id: studentId });
    if (error) throw error;
    return (data ?? []) as string[];
  },

  async timetablePublishedAt(studentId: string | null, date: string = todayISO()): Promise<string | null> {
    if (!studentId) return null;
    const { data, error } = await supabase.rpc("student_timetable_days", {
      _student_id: studentId, _from: date, _to: date,
    });
    if (error) throw error;
    return data?.[0]?.published_at ?? null;
  },

  async timetable(studentId: string | null, from = todayISO(), to = offsetDate(from, 13)) {
    const batchIds = await this.batchIds(studentId);
    if (batchIds.length === 0) return [];
    const { data, error } = await supabase
      .from("timetable_published")
      .select("*, room_ref:rooms(id,name,capacity), batch:batches(id,name)")
      .in("batch_id", batchIds)
      .gte("date", from)
      .lte("date", to)
      .order("date")
      .order("start_time");
    if (error) throw error;
    const slots = data ?? [];
    const byId = new Map<string, string | null>();
    for (const batchId of batchIds) {
      const { data: names } = await supabase.rpc("batch_faculty_names", { _batch_id: batchId });
      for (const n of names ?? []) byId.set(n.id, n.full_name);
    }
    return slots.map((s) => ({
      ...s,
      faculty: s.faculty_id
        ? { id: s.faculty_id, full_name: byId.get(s.faculty_id) ?? null }
        : null,
    }));
  },

  /** Tests scheduled from today onwards for the student's batches. */
  async upcomingTests(studentId: string | null) {
    const batchIds = await this.batchIds(studentId);
    if (batchIds.length === 0) return [];
    const { data, error } = await supabase
      .from("tests")
      .select("id, title, type, subject, date, max_marks, status, batch:batches(id,name)")
      .in("batch_id", batchIds)
      .neq("status", "cancelled")
      .gte("date", new Date().toISOString().slice(0, 10))
      .order("date", { ascending: true });
    if (error) throw error;
    return data ?? [];
  },

  /** Day-specific timetable changes (cancelled / changed / extra classes). */
  async dayChanges(studentId: string | null, from: string, to: string) {
    const batchIds = await this.batchIds(studentId);
    if (batchIds.length === 0) return [];
    const { data, error } = await supabase
      .from("timetable_changes")
      .select(
        "*, batch:batches(id,name), room_ref:rooms(id,name), slot:timetable_slots(id,subject,start_time,end_time)",
      )
      .in("batch_id", batchIds)
      .gte("date", from)
      .lte("date", to)
      .order("date")
      .order("start_time");
    if (error) throw error;
    return data ?? [];
  },

  async homework(studentId: string | null) {
    const batchIds = await this.batchIds(studentId);
    if (batchIds.length === 0) return [];
    const { data, error } = await supabase
      .from("homework")
      .select("*, batch:batches(id,name)")
      .in("batch_id", batchIds)
      .order("due_date", { ascending: false });
    if (error) throw error;
    return data ?? [];
  },

};

export function attendanceStats(rows: { status: string }[]) {
  const total = rows.length;
  const present = rows.filter((r) => r.status === "present").length;
  const late = rows.filter((r) => r.status === "late").length;
  const absent = rows.filter((r) => r.status === "absent").length;
  const pct = total === 0 ? 0 : Math.round(((present + late) / total) * 100);
  return { total, present, late, absent, pct };
}

export function feeStats(
  rows: { amount: number; amount_paid: number | null; status?: string | null }[],
) {
  const liveRows = rows.filter((f) => f.status !== "cancelled" && f.status !== "waived");
  const billed = liveRows.reduce((s, f) => s + Number(f.amount), 0);
  const paid = liveRows.reduce((s, f) => s + Number(f.amount_paid ?? 0), 0);
  return { billed, paid, due: Math.max(0, billed - paid) };
}
