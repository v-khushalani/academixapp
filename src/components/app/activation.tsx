import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { recordAction } from "@/lib/api/office";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
export function Activation({ students, batches }: { students: number; batches: number }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["office-actions", "activation", students, batches],
    queryFn: async () => {
      const checks = await Promise.all([
        supabase.from("office_actions").select("id").eq("kind", "opening").limit(1),
        supabase.from("attendance").select("id").limit(1),
        supabase
          .from("fees")
          .select("id")
          .gt("amount_paid", 0)
          .not("receipt_no", "is", null)
          .limit(1),
        supabase.from("faculty").select("id").limit(1),
        supabase
          .from("students")
          .select("id", { count: "exact", head: true })
          .eq("status", "active")
          .eq("approval_status", "approved")
          .not("user_id", "is", null),
        supabase.from("parent_students").select("student_id").limit(1000),
      ]);
      for (const r of checks) if (r.error) throw r.error;
      return {
        signed: !!checks[0].data?.length,
        attendance: !!checks[1].data?.length,
        receipt: !!checks[2].data?.length,
        staff: !!checks[3].data?.length,
        linked: checks[4].count,
        parents: new Set(checks[5].data?.map((x) => x.student_id)).size,
      };
    },
  });
  const sign = useMutation({
    mutationFn: () =>
      recordAction({ kind: "opening", note: "Opening balances checked against office records" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["office-actions"] }),
    onError: () => toast.error("Unable to record review"),
  });
  const d = q.data;
  if (!d)
    return q.isError ? (
      <button onClick={() => q.refetch()}>Setup check unavailable · Retry</button>
    ) : null;
  const tasks = [
    [!!batches, "Create a batch", "/app/batches"],
    [!!students, "Import students", "/app/students"],
    [d.signed, "Reconcile opening balances", "/app/fees"],
    [d.staff, "Add a teacher", "/app/faculty"],
    [d.attendance, "Take attendance", "/app/attendance"],
    [d.receipt, "Issue first receipt", "/app/fees"],
  ] as const;
  const n = tasks.filter((t) => t[0]).length;
  return (
    <details className="my-4 rounded-xl border bg-card p-4 text-sm" open={n < 3}>
      <summary className="cursor-pointer font-medium">
        Setup {n}/6 · {d.linked}/{students} student logins linked · {d.parents} students with a
        parent link
      </summary>
      <div className="my-3 grid gap-2 sm:grid-cols-2">
        {tasks.map(([done, label, to]) => (
          <Link key={label} to={to} className="rounded-md bg-muted px-3 py-2">
            {done ? "✓" : "○"} {label}
          </Link>
        ))}
      </div>
      {!d.signed && students > 0 && (
        <Button
          size="sm"
          disabled={sign.isPending}
          onClick={() => {
            if (confirm("Have you checked the opening balances against the office register?"))
              sign.mutate();
          }}
        >
          Confirm opening review
        </Button>
      )}
    </details>
  );
}
