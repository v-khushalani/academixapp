import { balance } from "./office";

/** Batch prices are the fixed total; bills must never inflate it. */
export function feeTotals(batchFees: number[], scholarshipPercent = 0, flatDiscount = 0) {
  const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  const gross = round(batchFees.reduce((sum, fee) => sum + Math.max(0, fee), 0));
  const net = round(
    Math.max(
      0,
      gross -
        (gross * Math.min(100, Math.max(0, scholarshipPercent))) / 100 -
        Math.max(0, flatDiscount),
    ),
  );
  return { gross, discount: round(gross - net), net };
}
/** Compare only batch bills. A negotiated schedule must never be discounted twice. */
export function discountPreview(
  bills: { batch_id: string | null; amount: number; amount_paid: number; status: string }[],
  oldNet: number,
  newNet: number,
) {
  const rows = bills.filter((f) => f.batch_id && f.status !== "cancelled");
  const cents = (value: number) => Math.round(value * 100);
  const billed = rows.reduce((sum, f) => sum + cents(f.amount), 0);
  const paid = rows.reduce((sum, f) => sum + cents(f.amount_paid), 0);
  const pending = rows.reduce((sum, f) => sum + cents(balance(f)), 0);
  const mismatch = rows.length > 0 && billed !== cents(oldNet);
  const change = billed - cents(newNet);
  const error =
    mismatch && change !== 0
      ? "Review the instalments first. The new net must match the existing schedule."
      : rows.length && change > pending
        ? "Discount exceeds the unpaid amount. Paid receipts cannot be reduced."
        : null;
  return {
    mismatch,
    error,
    billed: billed / 100,
    paid: paid / 100,
    pending: error ? null : (pending - change) / 100,
  };
}
