/** Batch prices are the fixed total; bills must never inflate it. */
export function feeTotals(batchFees: number[], scholarshipPercent = 0, flatDiscount = 0) {
  const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  const gross = round(batchFees.reduce((sum, fee) => sum + Math.max(0, fee), 0));
  const net = round(Math.max(0, gross - gross * Math.min(100, Math.max(0, scholarshipPercent)) / 100 - Math.max(0, flatDiscount)));
  return { gross, discount: round(gross - net), net };
}