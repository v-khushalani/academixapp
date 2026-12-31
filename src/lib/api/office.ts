import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { pages } from "@/lib/office";
export type Action = Database["public"]["Tables"]["office_actions"]["Insert"];
export function events(from: string, to: string) {
  return pages((a, b) =>
    supabase
      .from("office_events")
      .select("*")
      .gte("paid_date", from)
      .lte("paid_date", to)
      .order("paid_date", { ascending: false })
      .order("id")
      .range(a, b),
  );
}
export function actions() {
  return pages((a, b) =>
    supabase
      .from("office_actions")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(a, b),
  );
}
export async function recordAction(row: Action) {
  const { error } = await supabase.from("office_actions").insert(row);
  if (error) throw error;
}
