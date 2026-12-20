// Compute in paise, rounding once to the nearest minor unit.
export function prorate(previous, next, start, end, now) {
  if (
    ![previous, next, start, end, now].every(Number.isSafeInteger) || previous <= 0 || next <= previous ||
    start > now || now >= end
  ) throw Error("INVALID_PERIOD");
  const duration = BigInt(end - start);
  return Number((BigInt(next - previous) * BigInt(end - now) + duration / 2n) / duration);
}
export function paddleChange(price, operation) {
  if (!/^pri_[a-z0-9]{26}$/.test(price) || !["upgrade", "downgrade"].includes(operation)) {
    throw Error("Invalid change");
  }
  return {
    items: [{ price_id: price, quantity: 1 }],
    proration_billing_mode: operation === "upgrade" ? "prorated_immediately" : "do_not_bill",
    on_payment_failure: "prevent_change",
  };
}
export function paddleDue(preview, currency) {
  const tx = preview?.immediate_transaction;
  const t = tx?.details?.totals;
  if (
    !t || (tx.currency_code || t.currency_code) !== currency ||
    !/^\d+$/.test(String(t.grand_total ?? t.total))
  ) throw Error("Missing immediate transaction");
  const due = Number(t.grand_total ?? t.total);
  if (!Number.isSafeInteger(due)) throw Error("Amount out of range");
  return due;
}
export function mandatePlan(offer) {
  if (
    offer.currency !== "INR" || !["month", "year"].includes(offer.period) ||
    !Number.isSafeInteger(offer.amountMinor) || offer.amountMinor <= 0
  ) throw Error("Bad mandate");
  return {
    plan_id: "plivex_" + offer.id + "_" + offer.amountMinor,
    plan_name: "Plivex " + offer.name,
    plan_type: "PERIODIC",
    plan_currency: "INR",
    plan_recurring_amount: offer.amountMinor / 100,
    plan_max_amount: offer.amountMinor / 100,
    plan_intervals: 1,
    plan_interval_type: offer.period.toUpperCase(),
  };
}
export function reference(id) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw Error("Bad request reference");
  return "pv_" + id.replaceAll("-", "");
}
export function requestId(ref) {
  return /^pv_[a-f0-9]{32}$/.test(ref)
    ? ref.slice(3).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5")
    : null;
}
