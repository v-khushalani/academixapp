/** Calendar arithmetic at noon avoids timezone and DST shifts across dates. */
export function offsetDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function dateWeekday(date: string): number {
  return new Date(`${date}T12:00:00`).getDay();
}

/** Publication belongs to the class date, even when prepared days in advance. */
export function timetableState(published: boolean, classCount: number): "pending" | "off" | "classes" {
  if (!published) return "pending";
  return classCount === 0 ? "off" : "classes";
}
