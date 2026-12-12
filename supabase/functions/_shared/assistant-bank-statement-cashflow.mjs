/** Aggregate imported bank statement rows into currency-separated monthly net movements. */
export function buildNovaBankStatementCashMovements(rows = []) {
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const month = String(row?.transaction_date || "").slice(0, 7);
    const currency = String(row?.currency_code || "").trim().toUpperCase();
    const amount = Number(row?.amount);
    const direction = String(row?.direction || "").toLowerCase();
    const status = String(row?.status || "").toLowerCase();
    if (status === "excluded") continue;
    if (!/^\d{4}-\d{2}$/.test(month) || !/^[A-Z]{3}$/.test(currency)) continue;
    if (!Number.isFinite(amount) || amount <= 0 || !["credit", "debit"].includes(direction)) continue;
    const key = month + "|" + currency;
    const current = groups.get(key) || {
      month,
      currency,
      net_movement: 0,
      transaction_count: 0,
      unmatched_count: 0,
    };
    current.net_movement += direction === "credit" ? amount : -amount;
    current.transaction_count += 1;
    if (status !== "matched") current.unmatched_count += 1;
    groups.set(key, current);
  }
  return [...groups.values()].sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency));
}
