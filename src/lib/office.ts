export function indiaDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function shiftDay(day: string, n: number) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function periods(today = indiaDay()) {
  const monthStart = today.slice(0, 7) + "-01";
  return { today, monthStart, lastMonthStart: shiftDay(monthStart, -1).slice(0, 7) + "-01" };
}
export function attendanceProgress(expected: Set<string>, actual: Set<string>) {
  const count = [...expected].filter((id) => actual.has(id)).length;
  return { count, total: expected.size, complete: expected.size > 0 && count === expected.size };
}
export function balance(f: {
  status?: string | null;
  amount: string | number;
  amount_paid?: string | number | null;
}) {
  return ["waived", "paid", "cancelled"].includes(f.status ?? "")
    ? 0
    : Math.max(0, Math.round((Number(f.amount) - Number(f.amount_paid ?? 0)) * 100) / 100);
}
export function recovery(
  rows: {
    student_id: string;
    amount: number | string;
    amount_paid?: number | string | null;
    status?: string | null;
    due_date?: string | null;
  }[],
  today = indiaDay(),
) {
  const students = new Set<string>(),
    past = new Set<string>();
  let overdue = 0,
    dueNow = 0,
    week = 0,
    future = 0,
    unscheduled = 0;
  const end = shiftDay(today, 7);
  for (const r of rows) {
    const n = Math.round(balance(r) * 100);
    if (!n) continue;
    students.add(r.student_id);
    if (!r.due_date) unscheduled += n;
    else if (r.due_date < today) {
      overdue += n;
      past.add(r.student_id);
    } else if (r.due_date === today) dueNow += n;
    else if (r.due_date <= end) week += n;
    else future += n;
  }
  return {
    students: students.size,
    past: past.size,
    overdue: overdue / 100,
    dueNow: dueNow / 100,
    week: week / 100,
    future: future / 100,
    unscheduled: unscheduled / 100,
  };
}
export async function pages<T>(
  get: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await get(rows.length, rows.length + 499);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
