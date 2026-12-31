import { useFeatures } from "@/hooks/use-features";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, MessageCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  batchesApi,
  feesApi,
  enrollmentsApi,
  studentsApi,
  type Student,
  type StudentInsert,
} from "@/lib/api";
import { Field } from "@/components/app/field";
import { useRefreshLinked } from "@/hooks/use-refresh-linked";
import { useAuth } from "@/hooks/use-auth";
import { can } from "@/lib/rbac";
import { supabase } from "@/integrations/supabase/client";
import { openWhatsApp } from "@/lib/whatsapp";
import { getInstitute } from "@/lib/academy-settings";
import { CLASSES } from "@/lib/constants";
import { batchesForClass } from "@/lib/class-match";
import { discountPreview, feeTotals } from "@/lib/fee-totals";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student?: Student | null;
};

export function StudentFormDialog({ open, onOpenChange, student }: Props) {
  const refresh = useRefreshLinked();
  const multi = useFeatures().isOn("multi_batch");
  const isEdit = Boolean(student);
  const { roles } = useAuth();
  const canEditDetails = can("student:edit", roles);
  const [showDetails, setShowDetails] = useState(false);
  /** create mode has two ways in: send a self-fill link, or type it all yourself */
  const [tab, setTab] = useState<"link" | "form">("link");

  useEffect(() => {
    if (open) {
      setShowDetails(!isEdit);
      setTab(isEdit ? "form" : "link");
    }
  }, [open, isEdit]);
  const [form, setForm] = useState<StudentInsert>({
    admission_no: "",
    full_name: "",
    phone: "",
    email: "",
    parent_name: "",
    class: "",
    school: "",
    address: "",
    status: "active",
    parent_phone: "",
    scholarship_percent: 0,
    discount: 0,
    father_name: "",
    father_phone: "",
    mother_name: "",
    mother_phone: "",
    preferred_contact: "father",
  });

  useEffect(() => {
    if (student) {
      setForm({
        admission_no: student.admission_no,
        full_name: student.full_name,
        phone: student.phone ?? "",
        email: student.email ?? "",
        parent_name: student.parent_name ?? "",
        parent_phone: student.parent_phone ?? "",
        father_name: student.father_name ?? "",
        father_phone: student.father_phone ?? "",
        mother_name: student.mother_name ?? "",
        mother_phone: student.mother_phone ?? "",
        preferred_contact: student.preferred_contact === "mother" ? "mother" : "father",
        class: student.class ?? "",
        school: student.school ?? "",
        address: student.address ?? "",
        status: student.status,
        batch_id: student.batch_id ?? undefined,
        scholarship_percent: student.scholarship_percent ?? 0,
        discount: student.discount ?? 0,
      });
    } else if (open) {
      setForm({
        admission_no: `ADM-${Date.now().toString().slice(-6)}`,
        full_name: "",
        phone: "",
        email: "",
        parent_name: "",
        parent_phone: "",
        class: "",
        school: "",
        address: "",
        status: "active",
        scholarship_percent: 0,
        discount: 0,
        father_name: "",
        father_phone: "",
        mother_name: "",
        mother_phone: "",
        preferred_contact: "father",
      });
    }
  }, [student, open]);

  /** every batch this student sits in — first one is the main batch */
  const [selection, setSelection] = useState<string[] | null>(null);
  const enrollment = useQuery({
    queryKey: ["student-batch-ids", student?.id],
    queryFn: () => enrollmentsApi.batchIds(student!.id),
    enabled: open && isEdit,
    staleTime: 0,
  });
  const schedule = useQuery({
    queryKey: ["discount-schedule", student?.id],
    queryFn: () => feesApi.forStudent(student!.id),
    enabled: open && isEdit,
    staleTime: 0,
  });
  useEffect(() => {
    setSelection(null);
  }, [open, student?.id]);
  const original = [
    ...new Set([...(student?.batch_id ? [student.batch_id] : []), ...(enrollment.data ?? [])]),
  ];
  const batchIds = selection ?? original;
  const changedBatches =
    original[0] !== batchIds[0] ||
    original.length !== batchIds.length ||
    original.some((id) => !batchIds.includes(id));
  const prices = useQuery({
    queryKey: ["batches"],
    queryFn: () => batchesApi.list(),
    enabled: open,
    staleTime: 0,
  });
  const batches = prices.data;
  const ready =
    prices.isSuccess &&
    !prices.isFetching &&
    (!isEdit || (enrollment.isSuccess && !enrollment.isFetching)) &&
    batchIds.every((id) => batches?.some((b) => b.id === id));

  /** Batches are tied to a class — only that class's batches (plus open ones) show. */
  const batchOptions = useMemo(() => {
    if (!batches) return [];
    return batchesForClass(batches, form.class);
  }, [batches, form.class]);

  const fees = (batches ?? [])
    .filter((b) => batchIds.includes(b.id))
    .map((b) => Number(b.default_fee));
  const feeSummary = feeTotals(
    fees,
    Number(form.scholarship_percent ?? 0),
    Number(form.discount ?? 0),
  );

  const changedDiscount =
    Number(form.discount ?? 0) !== Number(student?.discount ?? 0) ||
    Number(form.scholarship_percent ?? 0) !== Number(student?.scholarship_percent ?? 0);
  const oldNet = feeTotals(
    fees,
    Number(student?.scholarship_percent ?? 0),
    Number(student?.discount ?? 0),
  ).net;
  const preview =
    student && schedule.isSuccess && !schedule.isFetching && !changedBatches
      ? discountPreview(schedule.data, oldNet, feeSummary.net)
      : null;
  const problem = !ready
    ? prices.isFetching || enrollment.isFetching
      ? "Loading batches…"
      : "Could not verify batches. Reopen to retry."
    : !changedDiscount
      ? null
      : student && changedBatches
        ? "Save batch changes separately before changing a discount."
        : Number(form.discount ?? 0) > feeTotals(fees, Number(form.scholarship_percent ?? 0)).net
          ? "Discount exceeds the fee after scholarship."
          : student && !preview
            ? "Wait for the fee schedule or reopen to retry."
            : preview?.mismatch
              ? "Discount changes are paused until the instalment difference is reconciled."
              : preview?.error;
  const mutation = useMutation({
    mutationFn: async (input: StudentInsert) => {
      const pc = input.preferred_contact === "mother" ? "mother" : "father";
      const payload: StudentInsert = {
        ...input,
        preferred_contact: pc,
        parent_name:
          pc === "mother"
            ? (input.mother_name ?? input.parent_name ?? "")
            : (input.father_name ?? input.parent_name ?? ""),
        parent_phone:
          pc === "mother"
            ? (input.mother_phone ?? input.parent_phone ?? "")
            : (input.father_phone ?? input.parent_phone ?? ""),
      };
      if (student && !changedDiscount) {
        delete payload.discount;
        delete payload.scholarship_percent;
      }
      const saved = (isEdit && student
        ? await studentsApi.update(student.id, { ...payload, batch_id: batchIds[0] ?? null })
        : await studentsApi.create({
            ...payload,
            batch_id: batchIds[0] ?? null,
          })) as unknown as Student | null;
      if (saved?.id && (!student || changedBatches)) await enrollmentsApi.set(saved.id, batchIds);
      return saved;
    },
    onSuccess: () => {
      toast.success(isEdit ? "Student updated" : "Student added");
      refresh();
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.father_name?.trim() || !form.father_phone?.trim()) {
      toast.error("Father's name & phone are required");
      return;
    }
    if (!form.mother_name?.trim() || !form.mother_phone?.trim()) {
      toast.error("Mother's name & phone are required");
      return;
    }
    if (problem) return toast.error(problem);
    mutation.mutate(form);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit student" : "New student"}</DialogTitle>
          <DialogDescription className="sr-only">
            Review student details, batches and fees before saving.
          </DialogDescription>
        </DialogHeader>
        {!isEdit && (
          <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5">
            {(
              [
                ["link", "Send self-fill link"],
                ["form", "Fill the form myself"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === k
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {!isEdit && tab === "link" ? (
          <SelfFillLink onDone={() => onOpenChange(false)} />
        ) : (
          <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
            {isEdit && (
              <div className="sm:col-span-2 flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2">
                <p className="text-xs text-muted-foreground">
                  {canEditDetails
                    ? "Enrolment details are locked after the student submits the form. Only admins can change them."
                    : "Enrolment details can only be changed by an admin."}
                </p>
                {canEditDetails && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowDetails((v) => !v)}
                  >
                    {showDetails ? "Hide details" : "Edit details"}
                  </Button>
                )}
              </div>
            )}
            {showDetails && (
              <>
                <Field label="Admission #">
                  <Input
                    value={form.admission_no}
                    onChange={(e) => setForm({ ...form, admission_no: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Full name">
                  <Input
                    value={form.full_name}
                    onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Class">
                  <Select
                    value={form.class || "none"}
                    onValueChange={(v) => setForm({ ...form, class: v === "none" ? "" : v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select class" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      {CLASSES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="School">
                  <Input
                    value={form.school ?? ""}
                    onChange={(e) => setForm({ ...form, school: e.target.value })}
                  />
                </Field>
                <Field label="Father's name *">
                  <Input
                    value={form.father_name ?? ""}
                    onChange={(e) => setForm({ ...form, father_name: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Father's phone *">
                  <Input
                    value={form.father_phone ?? ""}
                    onChange={(e) => setForm({ ...form, father_phone: e.target.value })}
                    placeholder="10-digit"
                    required
                  />
                </Field>
                <Field label="Mother's name *">
                  <Input
                    value={form.mother_name ?? ""}
                    onChange={(e) => setForm({ ...form, mother_name: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Mother's phone *">
                  <Input
                    value={form.mother_phone ?? ""}
                    onChange={(e) => setForm({ ...form, mother_phone: e.target.value })}
                    placeholder="10-digit"
                    required
                  />
                </Field>
                <Field label="Default WhatsApp contact" className="sm:col-span-2">
                  <Select
                    value={form.preferred_contact ?? "father"}
                    onValueChange={(v) => setForm({ ...form, preferred_contact: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="father">Father</SelectItem>
                      <SelectItem value="mother">Mother</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Phone">
                  <Input
                    value={form.phone ?? ""}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </Field>
                <Field label="Email">
                  <Input
                    type="email"
                    value={form.email ?? ""}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </Field>
              </>
            )}
            <Field label="Batches" className="sm:col-span-2">
              <div className="rounded-md border border-border bg-background p-2">
                {batchOptions.length === 0 ? (
                  <p className="px-1 py-2 text-xs text-muted-foreground">
                    No batch matches this class yet.
                  </p>
                ) : (
                  <div className="grid gap-1 sm:grid-cols-2">
                    {batchOptions.map((b) => {
                      const checked = batchIds.includes(b.id);
                      return (
                        <label
                          key={b.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted/60"
                        >
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[var(--primary)]"
                            checked={checked}
                            disabled={!ready}
                            onChange={() =>
                              setSelection(
                                batchIds.includes(b.id)
                                  ? batchIds.filter((x) => x !== b.id)
                                  : multi
                                    ? [...batchIds, b.id]
                                    : [b.id],
                              )
                            }
                          />
                          <span className="flex-1">{b.name}</span>
                          {checked && batchIds[0] === b.id && (
                            <span className="text-[10px] uppercase tracking-wide text-primary">
                              Main
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </Field>
            <Field label="Scholarship (%)">
              <Input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={form.scholarship_percent ?? 0}
                onChange={(e) => setForm({ ...form, scholarship_percent: Number(e.target.value) })}
              />
            </Field>
            <Field label="Discount (₹)">
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.discount ?? 0}
                onChange={(e) => setForm({ ...form, discount: Number(e.target.value) })}
              />
            </Field>
            {ready && (
              <div
                aria-live="polite"
                className="grid grid-cols-3 gap-2 rounded-md bg-muted p-3 text-sm sm:col-span-2"
              >
                <div>
                  Total fee
                  <p className="font-semibold">₹{feeSummary.gross.toLocaleString("en-IN")}</p>
                </div>
                <div>
                  Discount
                  <p className="font-semibold">−₹{feeSummary.discount.toLocaleString("en-IN")}</p>
                </div>
                <div>
                  Net fee<p className="font-semibold">₹{feeSummary.net.toLocaleString("en-IN")}</p>
                </div>
                {preview && (
                  <div className="col-span-3 border-t pt-2">
                    Batch paid ₹{preview.paid.toLocaleString("en-IN")}
                    {preview.pending !== null && !problem && (
                      <> · Pending after save ₹{preview.pending.toLocaleString("en-IN")}</>
                    )}
                    {preview.mismatch && (
                      <p>
                        Existing instalments total ₹{preview.billed.toLocaleString("en-IN")}. Check
                        this difference before editing.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
            {problem && (
              <p role="alert" className="text-sm text-destructive sm:col-span-2">
                {problem}
              </p>
            )}
            <Field label="Status" className="sm:col-span-2">
              <Select
                value={form.status ?? "active"}
                onValueChange={(v) => setForm({ ...form, status: v as StudentInsert["status"] })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="alumni">Alumni</SelectItem>
                  {form.status === "dropped" && <SelectItem value="dropped">Dropped</SelectItem>}
                </SelectContent>
              </Select>
            </Field>
            {showDetails && (
              <Field label="Address" className="sm:col-span-2">
                <Input
                  value={form.address ?? ""}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </Field>
            )}
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending || Boolean(problem)}>
                {mutation.isPending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Name + phone is all the front desk needs: the student fills the rest through
 * the link, so nobody re-types an enrolment form.
 */
function SelfFillLink({ onDone }: { onDone: () => void }) {
  const refresh = useRefreshLinked();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [link, setLink] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: async () => {
      const token = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
      const { data, error } = await supabase
        .from("students")
        .insert({
          full_name: fullName.trim(),
          phone: phone.trim() || null,
          admission_no: `ADM-${Date.now().toString().slice(-6)}`,
          onboarding_token: token,
          status: "active",
        })
        .select("id, onboarding_token")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (row) => {
      setLink(`${window.location.origin}/onboard/${row.onboarding_token}`);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (link) {
    const msg = `Hello ${fullName},\n\nWelcome to ${getInstitute().name || "our institute"}. Please fill your admission details here:\n${link}\n\nThank you.`;
    return (
      <div className="space-y-3">
        <div className="rounded-md border border-border bg-muted/40 p-2">
          <p className="break-all font-mono text-xs">{link}</p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="flex-1 gap-1.5"
            onClick={() =>
              navigator.clipboard.writeText(link).then(() => toast.success("Link copied"))
            }
          >
            <Copy className="h-4 w-4" />
            Copy link
          </Button>
          <Button
            type="button"
            className="flex-1 gap-1.5 bg-success text-success-foreground hover:bg-success/90"
            onClick={() => {
              if (!openWhatsApp(phone, msg)) toast.error("Add a phone number to send on WhatsApp");
            }}
          >
            <MessageCircle className="h-4 w-4" />
            Send on WhatsApp
          </Button>
        </div>
        <DialogFooter>
          <Button type="button" onClick={onDone}>
            Done
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!fullName.trim()) return toast.error("Name is required");
        mut.mutate();
      }}
    >
      <Field label="Student name">
        <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required autoFocus />
      </Field>
      <Field label="WhatsApp number">
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit" />
      </Field>

      <DialogFooter>
        <Button type="submit" disabled={mut.isPending}>
          {mut.isPending ? "Creating…" : "Create & get link"}
        </Button>
      </DialogFooter>
    </form>
  );
}
