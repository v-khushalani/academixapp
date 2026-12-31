import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { indiaDay, pages } from "@/lib/office";
import { inr } from "@/lib/payments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
const stages = [
  "Contacted",
  "Demo",
  "Pilot",
  "Activated",
  "Paid",
  "Support",
  "Lost",
  "Opted out",
  "Churned",
];
export function Pipeline() {
  const qc = useQueryClient(),
    today = indiaDay();
  const [selected, select] = useState(""),
    [stage, setStage] = useState("Contacted");
  const q = useQuery({
    queryKey: ["platform", "pipeline"],
    queryFn: () =>
      pages((a, b) =>
        supabase
          .from("platform_pipeline")
          .select("*")
          .order("created_at", { ascending: false })
          .order("id")
          .range(a, b),
      ),
  });
  const entries = q.data ?? [],
    latest = [...new Map([...entries].reverse().map((r) => [r.prospect, r])).values()].sort(
      (a, b) => (a.next_on ?? "9999").localeCompare(b.next_on ?? "9999"),
    );
  const active = latest.find((r) => r.prospect === selected);
  const ended = ["Lost", "Opted out", "Churned"].includes(stage);
  const save = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const f = new FormData(form),
        read = (k: string) => String(f.get(k) ?? "").trim();
      if (active?.stage === "Opted out") throw Error("Do not contact this prospect");
      const { error } = await supabase.from("platform_pipeline").insert({
        prospect: active?.prospect ?? crypto.randomUUID(),
        name: active?.name ?? read("name"),
        source: active?.source ?? read("source"),
        stage,
        notes: read("notes"),
        next_on: ended ? null : read("date"),
        minutes: Number(read("minutes")),
        cost: Number(read("cost")),
      });
      if (error) throw Error("Entry could not be saved");
      form.reset();
    },
    onError: (e: Error) => toast.error(e.message),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["platform", "pipeline"] });
      select("");
      setStage("Contacted");
      toast.success("Activity recorded");
    },
  });
  if (!q.data)
    return q.isError ? <button onClick={() => q.refetch()}>Reload sales activity</button> : null;
  const reached = (s: string) =>
    new Set(entries.filter((r) => r.stage === s).map((r) => r.prospect)).size;
  const spend = entries
    .filter((r) => r.stage !== "Support")
    .reduce((s, r) => s + Number(r.cost), 0);
  return (
    <details className="rounded-xl border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        Institute sales &amp; support ·{" "}
        {latest.filter((r) => r.next_on && r.next_on <= today).length} follow-ups due
      </summary>
      <p className="my-3">
        {latest.length} prospects · {reached("Demo")} demos · {reached("Pilot")} pilots ·{" "}
        {reached("Activated")} activated · {reached("Paid")} marked paid · {reached("Churned")}{" "}
        churned
      </p>
      <p className="text-xs text-muted-foreground">
        Reported acquisition spend {inr(spend)} ·{" "}
        {reached("Paid") ? inr(spend / reached("Paid")) : "—"} per recorded win ·{" "}
        {entries.filter((r) => r.stage === "Support").reduce((s, r) => s + r.minutes, 0)} support
        minutes. Confirm revenue in the subscription register.
      </p>
      <div className="my-3 flex max-h-48 flex-col overflow-auto">
        {latest.map((r) => (
          <button
            type="button"
            className="border-b py-2 text-left"
            key={r.id}
            onClick={() => {
              select(r.prospect);
              setStage(r.stage);
            }}
          >
            {r.next_on ?? "Closed"} · {r.name} · {r.stage} · {r.source}
          </button>
        ))}
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          select("");
          setStage("Contacted");
        }}
      >
        New prospect
      </Button>
      {active && (
        <div className="my-3">
          <strong>{active.name}</strong>
          {entries
            .filter((r) => r.prospect === selected)
            .map((r) => (
              <p className="break-words" key={r.id}>
                {indiaDay(new Date(r.created_at))} · {r.stage} · {r.notes}
              </p>
            ))}
        </div>
      )}
      {active?.stage !== "Opted out" && (
        <form
          key={selected}
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(e.currentTarget);
          }}
        >
          {!active && (
            <>
              <Input
                required
                name="name"
                placeholder="Institute"
                aria-label="Institute"
                maxLength={120}
              />
              <Input
                required
                name="source"
                placeholder="Lead source"
                aria-label="Lead source"
                maxLength={80}
              />
            </>
          )}
          <select
            aria-label="Stage"
            className="rounded-md border bg-background p-2"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
          >
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {!ended && (
            <label>
              Next action
              <Input required type="date" min={today} name="date" />
            </label>
          )}
          <Input
            required
            className="sm:col-span-2"
            name="notes"
            maxLength={500}
            placeholder={ended ? "Reason for closure" : "Outcome, objection and next action"}
            aria-label="Call outcome"
          />
          <label>
            Minutes
            <Input name="minutes" type="number" defaultValue="0" min="0" />
          </label>
          <label>
            Cost ₹<Input name="cost" type="number" defaultValue="0" step=".01" min="0" />
          </label>
          <Button disabled={save.isPending}>Record activity</Button>
        </form>
      )}
    </details>
  );
}
