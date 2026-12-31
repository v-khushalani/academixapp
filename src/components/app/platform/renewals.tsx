import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { indiaDay, pages, shiftDay } from "@/lib/office";
import { inr } from "@/lib/payments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import type { PlatformInstitute } from "./shared";
export function Renewals({ institutes }: { institutes: PlatformInstitute[] }) {
  const qc = useQueryClient(),
    today = indiaDay();
  const q = useQuery({
    queryKey: ["platform", "receipts"],
    queryFn: () =>
      pages((a, b) =>
        supabase
          .from("platform_receipts")
          .select("*")
          .order("renew_on", { ascending: false })
          .order("id")
          .range(a, b),
      ),
  });
  const save = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const f = new FormData(form),
        get = (k: string) => String(f.get(k)).trim();
      if (get("renew") <= get("start")) throw Error("Renewal must be after the start date");
      const { error } = await supabase.from("platform_receipts").insert({
        institute_id: get("institute"),
        reference: get("reference"),
        received: Number(get("amount")),
        paid_on: get("paid"),
        starts_on: get("start"),
        renew_on: get("renew"),
      });
      if (error) throw Error("Receipt not recorded. Check the reference and permissions.");
      form.reset();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "receipts"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  if (!q.data)
    return <p>{q.isError ? "Subscription records unavailable" : "Loading subscriptions…"}</p>;
  const receipts = q.data;
  const current = institutes.map((i) => ({
    i,
    r: receipts.find((r) => r.institute_id === i.id && r.starts_on <= today && r.renew_on > today),
  }));
  const active = current.filter((x) => x.r);
  const arr = active.reduce(
    (s, { r }) =>
      s +
      (r
        ? (Number(r.received) * 365) /
          ((Date.parse(r.renew_on) - Date.parse(r.starts_on)) / 86400000)
        : 0),
    0,
  );
  const due = current
    .map(({ i }) => ({ i, r: receipts.find((r) => r.institute_id === i.id) }))
    .filter(({ r }) => r && r.renew_on <= shiftDay(today, 60))
    .sort((a, b) => a.r!.renew_on.localeCompare(b.r!.renew_on));
  return (
    <section className="rounded-xl border bg-card p-4 text-sm">
      <h2 className="font-semibold">Subscriptions · recorded receipts only</h2>
      <div className="my-3 grid gap-2 sm:grid-cols-3">
        <span>
          {active.length} paid now · {institutes.filter((i) => i.plan === "trial").length} trial
          labels
        </span>
        <span>{inr(receipts.reduce((s, r) => s + Number(r.received), 0))} received</span>
        <span>{inr(arr)} annualised at 365 days</span>
      </div>
      <details>
        <summary className="cursor-pointer">
          Renewals within 60 days or expired · {due.length}
        </summary>
        {due.map(({ i, r }) => (
          <p key={i.id} className="my-2">
            {i.name} · {r!.renew_on} ·{" "}
            {r!.renew_on <= today
              ? "Expired"
              : r!.renew_on <= shiftDay(today, 7)
                ? "Within 7 days"
                : r!.renew_on <= shiftDay(today, 30)
                  ? "Within 30 days"
                  : "Within 60 days"}
          </p>
        ))}
      </details>
      <details className="mt-3">
        <summary className="cursor-pointer">Record a verified subscription receipt</summary>
        <form
          className="my-3 grid gap-3 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              confirm("Record this receipt? Institute permissions and plans will stay unchanged.")
            )
              save.mutate(e.currentTarget);
          }}
        >
          <label>
            Institute
            <select
              required
              name="institute"
              className="block h-10 w-full rounded-md border bg-background"
            >
              <option value="">Choose institute</option>
              {institutes.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Reference
            <Input required name="reference" maxLength={100} />
          </label>
          <label>
            Received ₹<Input required min=".01" step=".01" type="number" name="amount" />
          </label>
          <label>
            Paid on
            <Input required name="paid" type="date" defaultValue={today} max={today} />
          </label>
          <label>
            Starts
            <Input required name="start" type="date" defaultValue={today} />
          </label>
          <label>
            Renewal
            <Input required name="renew" type="date" />
          </label>
          <Button disabled={save.isPending}>Record receipt</Button>
        </form>
        {receipts.map((r) => (
          <p key={r.id}>
            {r.paid_on} · {institutes.find((i) => i.id === r.institute_id)?.name} · {r.reference} ·{" "}
            {inr(r.received)}
          </p>
        ))}
      </details>
    </section>
  );
}
