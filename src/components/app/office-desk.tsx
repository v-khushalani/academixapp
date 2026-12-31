import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { feesApi } from "@/lib/api";
import { actions, events, recordAction } from "@/lib/api/office";
import { indiaDay, balance, shiftDay, pages } from "@/lib/office";
import { supabase } from "@/integrations/supabase/client";
import { openWhatsApp } from "@/lib/whatsapp";
import { inr } from "@/lib/payments";
type Bill = Awaited<ReturnType<typeof feesApi.list>>[number];
const cash = (m?: string | null) => m?.trim().toLowerCase() === "cash";
export function OfficeDesk({ rows, collect }: { rows: Bill[]; collect: (bill: Bill) => void }) {
  const { roles, user } = useAuth(),
    qc = useQueryClient(),
    today = indiaDay();
  const owner = roles.some((r) => ["owner", "admin", "superadmin"].includes(r));
  const finance = owner || roles.includes("accountant");
  const [tab, setTab] = useState(""),
    [day, setDay] = useState(today),
    [actual, setActual] = useState(""),
    [opening, setOpening] = useState("0"),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("overdue");
  const history = useQuery({ queryKey: ["office-actions", user?.id], queryFn: actions });
  const ledger = useQuery({
    queryKey: ["office-events", day],
    queryFn: () => events(day, day),
    enabled: tab === "close",
  });
  const expenses = useQuery({
    queryKey: ["office-closing", day],
    queryFn: () =>
      pages((a, b) =>
        supabase
          .from("expenses")
          .select("amount,payment_method")
          .eq("date", day)
          .order("id")
          .range(a, b),
      ),
    enabled: tab === "close" && finance,
  });
  const save = useMutation({
    mutationFn: recordAction,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["office-actions"] });
      toast.success("Entry recorded");
    },
    onError: () => toast.error("Entry was not saved. Check permissions and refresh."),
  });
  const log = history.data ?? [],
    payments = ledger.data ?? [],
    costs = expenses.data ?? [];
  const totals = new Map<string, number>();
  for (const p of payments) {
    const m = p.method?.trim().toLowerCase() || "unknown";
    totals.set(m, (totals.get(m) ?? 0) + Number(p.amount_paid));
  }
  const cashOut = costs
    .filter((e) => cash(e.payment_method))
    .reduce((s, e) => s + Number(e.amount), 0);
  const expected = Number(opening) + (totals.get("cash") ?? 0) - cashOut;
  const submission = log.find((a) => a.kind === "close" && a.due === day);
  const approved =
    submission && log.some((a) => a.kind === "approve" && a.subject === submission.id);
  const outstanding = rows
    .filter((b) => balance(b) > 0)
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  const follow = outstanding.map((b) => ({ b, last: log.find((a) => a.subject === b.id) }));
  const target = follow.filter(
    ({ b, last }) =>
      (b.student?.full_name ?? "").toLowerCase().includes(search.toLowerCase()) &&
      (filter === "all" ||
        (filter === "callbacks" && last?.due && last.due <= today) ||
        (filter === "week" &&
          b.due_date &&
          b.due_date > today &&
          b.due_date <= shiftDay(today, 7)) ||
        (filter === "today" && b.due_date === today) ||
        (filter === "overdue" && b.due_date && b.due_date < today)),
  );
  const promised = follow.reduce(
    (s, { b, last }) =>
      s +
      (last?.kind === "promise" && last.due && last.due >= today && last.due <= shiftDay(today, 7)
        ? Math.min(Number(last.amount), balance(b))
        : 0),
    0,
  );
  return (
    <section className="mt-5 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">Office desk</strong>
        {history.data && (
          <span className="text-xs text-muted-foreground">
            {inr(promised)} promised through {shiftDay(today, 7)}
          </span>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => setTab(tab === "recover" ? "" : "recover")}
        >
          Fee follow-ups
        </Button>
        {finance && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setTab(tab === "close" ? "" : "close")}
          >
            Daily close
          </Button>
        )}
      </div>
      {history.isError ? (
        <button onClick={() => history.refetch()}>Could not load history · Retry</button>
      ) : history.isLoading ? (
        <p>Loading office history…</p>
      ) : (
        <>
          {tab === "recover" && (
            <>
              <div className="my-3 flex flex-wrap gap-2">
                <Input
                  className="max-w-xs"
                  placeholder="Search students"
                  aria-label="Search students"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  className="rounded-md border bg-background p-2"
                  aria-label="Follow-up filter"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="overdue">Overdue</option>
                  <option value="today">Due today</option>
                  <option value="week">Next 7 days</option>
                  <option value="callbacks">Callbacks due</option>
                  <option value="all">All balances</option>
                </select>
              </div>
              <p>
                {target.length} instalments · {inr(target.reduce((s, r) => s + balance(r.b), 0))}
              </p>
              {target.map(({ b, last }) => {
                const phone = b.student?.parent_phone || b.student?.phone;
                return (
                  <details key={b.id} className="border-t py-3">
                    <summary className="cursor-pointer">
                      {b.student?.full_name ?? "Student"} · {inr(balance(b))} · Due{" "}
                      {b.due_date ?? "unscheduled"}{" "}
                      {last && (
                        <span className="text-primary">
                          {" "}
                          · {last.kind} {last.due}{" "}
                          {last.actor === user?.id ? "· Mine" : "· Assigned"}
                        </span>
                      )}
                    </summary>
                    <div className="my-3 flex flex-wrap items-center gap-3">
                      {phone && (
                        <>
                          <a className="underline" href={"tel:" + phone}>
                            Call
                          </a>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (
                                !openWhatsApp(
                                  phone,
                                  "Hello, please confirm the payment date for the " +
                                    inr(balance(b)) +
                                    " instalment for " +
                                    b.student?.full_name +
                                    " due " +
                                    (b.due_date ?? "soon") +
                                    ". Thank you.",
                                )
                              )
                                toast.error("Check the phone number");
                            }}
                          >
                            Draft reminder
                          </Button>
                        </>
                      )}
                      <Button size="sm" onClick={() => collect(b)}>
                        Collect
                      </Button>
                    </div>
                    <form
                      className="grid gap-2 sm:grid-cols-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const form = e.currentTarget,
                          fd = new FormData(form),
                          amount = Number(fd.get("amount"));
                        try {
                          await save.mutateAsync({
                            kind: amount ? "promise" : "call",
                            subject: b.id,
                            amount,
                            due: String(fd.get("due")),
                            note: String(fd.get("note")).trim(),
                          });
                          form.reset();
                        } catch {
                          return;
                        }
                      }}
                    >
                      <label>
                        Next contact or payment date
                        <Input required name="due" min={today} type="date" />
                      </label>
                      <label>
                        Promised amount, if any
                        <Input name="amount" type="number" min="0" max={balance(b)} step=".01" />
                      </label>
                      <Input
                        name="note"
                        aria-label="Call notes"
                        placeholder="Call outcome"
                        maxLength={500}
                        required
                      />
                      <Button disabled={save.isPending}>Assign to me &amp; save</Button>
                    </form>
                    {log
                      .filter((a) => a.subject === b.id)
                      .map((a) => (
                        <p className="mt-2 break-words text-xs" key={a.id}>
                          {indiaDay(new Date(a.created_at))} · {a.note} ·{" "}
                          {a.amount ? inr(a.amount) : "Call"} · {a.due}
                        </p>
                      ))}
                  </details>
                );
              })}
            </>
          )}
          {tab === "close" && finance && (
            <div className="mt-4 space-y-3">
              <label>
                Business day
                <Input
                  type="date"
                  value={day}
                  max={today}
                  onChange={(e) => {
                    if (e.target.value) {
                      setDay(e.target.value);
                      setActual("");
                      setOpening("0");
                    }
                  }}
                />
              </label>
              {ledger.isError || expenses.isError ? (
                <p role="alert">Unable to reconcile. Reload payments and expenses.</p>
              ) : !ledger.data || !expenses.data ? (
                <p>Loading ledger…</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-4">
                    {[...totals].map(([m, n]) => (
                      <strong className="capitalize" key={m}>
                        {m} · {inr(n)}
                      </strong>
                    ))}
                    <span>Cash expenses · {inr(cashOut)}</span>
                  </div>
                  {payments.some((p) => p.legacy) && (
                    <p>
                      Includes opening balances at the last recorded payment date. Check the
                      original register.
                    </p>
                  )}
                  {payments
                    .filter((p) => !cash(p.method))
                    .map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center gap-2">
                        {p.method || "Unclassified"} · {p.receipt_no || p.id.slice(0, 8)} ·{" "}
                        {inr(p.amount_paid)}
                        {log.some((a) => a.kind === "verify" && a.subject === p.id) ? (
                          "Matched by staff"
                        ) : (
                          <form
                            className="flex gap-2"
                            onSubmit={(e) => {
                              e.preventDefault();
                              save.mutate({
                                kind: "verify",
                                subject: p.id,
                                note: String(new FormData(e.currentTarget).get("ref")).trim(),
                              });
                            }}
                          >
                            <Input
                              placeholder="Bank reference"
                              aria-label="Bank reference"
                              name="ref"
                              required
                              maxLength={100}
                            />
                            <Button disabled={save.isPending} size="sm">
                              Mark matched
                            </Button>
                          </form>
                        )}
                      </div>
                    ))}
                  {costs.some((e) => !e.payment_method) && (
                    <p role="alert">Some expenses have no method. Check these before closing.</p>
                  )}
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      save.mutate({
                        kind: "close",
                        due: day,
                        amount: Number(actual),
                        note:
                          "Opening " +
                          opening +
                          " · Cash expenses " +
                          cashOut +
                          " · Expected " +
                          expected.toFixed(2) +
                          " · Actual " +
                          actual +
                          " · Difference " +
                          (Number(actual) - expected).toFixed(2) +
                          " · " +
                          new FormData(e.currentTarget).get("reason"),
                      });
                    }}
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <label>
                        Opening cash
                        <Input
                          required
                          type="number"
                          min="0"
                          step=".01"
                          value={opening}
                          onChange={(e) => setOpening(e.target.value)}
                        />
                      </label>
                      <label>
                        Counted cash
                        <Input
                          required
                          type="number"
                          min="0"
                          step=".01"
                          value={actual}
                          onChange={(e) => setActual(e.target.value)}
                        />
                      </label>
                    </div>
                    <p>
                      Expected ₹{expected.toFixed(2)} · Difference{" "}
                      {actual ? "₹" + (Number(actual) - expected).toFixed(2) : "—"}
                    </p>
                    <Input
                      name="reason"
                      aria-label="Closing note"
                      placeholder="Explain any difference"
                      required={Math.abs(Number(actual) - expected) >= 0.005}
                      maxLength={200}
                    />
                    <Button disabled={save.isPending}>Submit cash count</Button>
                  </form>
                  {submission && (
                    <p>
                      {submission.note} ·{" "}
                      {approved ? (
                        "Approved"
                      ) : owner ? (
                        <Button
                          size="sm"
                          disabled={save.isPending}
                          onClick={() =>
                            save.mutate({
                              kind: "approve",
                              subject: submission.id,
                              note: "Cash count approved",
                            })
                          }
                        >
                          Approve count
                        </Button>
                      ) : (
                        "Awaiting approval"
                      )}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
