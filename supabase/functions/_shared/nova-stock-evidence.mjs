// Aggregate totals and capped rows have different coverage. Never add them together.
const numeric = value => (typeof value === "number" || (typeof value === "string" && value.trim())) && Number.isFinite(Number(value));

export function stockEvidence(context) {
  const analytics = context?.business_analytics;
  if (analytics?.ok !== true || analytics.verified !== true) return null;
  const levels = Array.isArray(context.stock_levels) ? context.stock_levels : [];
  const valid = levels.filter(row => row?.product_id && numeric(row.quantity) &&
    numeric(row.reorder_level) && Number(row.reorder_level) > 0);
  const low = valid.filter(row => Number(row.quantity) <= Number(row.reorder_level));
  const raw = context.inventory_analytics?.low_stock_count;
  const total = numeric(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) >= 0 ? Number(raw) : null;
  const conflict = total !== null && total < low.length;
  const gap = low.reduce((sum, row) => sum + (Number(row.reorder_level) - Number(row.quantity)), 0);
  return {
    low,
    summary: {
      workspaceCount: conflict ? null : total,
      conflict,
      configuredRowsSeen: valid.length,
      lowRowsSeen: low.length,
      visibleGap: low.length && Number.isFinite(gap) ? Number(gap.toFixed(6)) : null,
    },
  };
}

export function stockRecovery(query, context) {
  if (!/low\s*stock|reorder|कम स्टॉक/i.test(query) ||
      /\b(create|send|save|update|delete|order|buy|banao|bhejo)\b/i.test(query)) return "";
  const summary = stockEvidence(context)?.summary;
  if (!summary?.lowRowsSeen || summary.visibleGap === null) return "";
  const hindi = /[\u0900-\u097f]|\b(aur|batao|kitna|kitne|dikhao|nikalo|nahi|mera|karo)\b/i.test(query);
  const lines = [hindi
    ? "Partial jawab. Loaded stock rows mein " + summary.lowRowsSeen + " reorder level par ya neeche hain. Inki total kami " + summary.visibleGap + " units hai."
    : "Partial answer. Among loaded stock rows, " + summary.lowRowsSeen + " are at or below reorder level. Their combined shortfall is " + summary.visibleGap + " units."];
  if (/overdue|बकाया/i.test(query)) {
    const rows = context.receivables_analytics;
    for (const row of Array.isArray(rows) ? rows : []) {
      if (/^[A-Z]{3}$/.test(row?.currency) && Number.isSafeInteger(row.overdue_invoice_count) && row.overdue_invoice_count >= 0)
        lines.push(row.currency + " overdue invoices: " + row.overdue_invoice_count);
    }
    lines.push(hindi ? "Invoice IDs aur count ka farq verify nahi hua." : "Invoice IDs and count discrepancies remain unverified.");
  }
  return lines.join("\n");
}
