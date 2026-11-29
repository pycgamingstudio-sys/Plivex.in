const SOURCES = Object.freeze({
  invoices: { plan: "invoices", limit: 250 },
  expenses: { plan: "expenses", limit: 250 },
  stock: { plan: "stock", limit: 250 },
  stock_movements: { plan: "inventory", limit: 250 },
  inventory_batches: { plan: "inventory", limit: 250 },
  purchase_orders: { plan: "purchasing", limit: 100 },
  purchase_order_items: { plan: "purchasing", limit: 500 },
  purchase_receipts: { plan: "purchasing", limit: 100 },
});

/** @param {{ plan?: Record<string, boolean>, errors?: string[], counts?: Record<string, number> }} input */
export function buildNovaAnalyticsDataCoverage({ plan = {}, errors = [], counts = {} } = {}) {
  const failed = new Set(Array.isArray(errors) ? errors : []);
  const sources = Object.fromEntries(Object.entries(SOURCES).map(([name, config]) => {
    const requested = Boolean(plan[config.plan]);
    const loaded = Math.max(0, Number.isFinite(Number(counts[name])) ? Number(counts[name]) : 0);
    const unavailable = requested && failed.has(name);
    const possiblyTruncated = requested && !unavailable && loaded >= config.limit;
    const status = !requested ? "not_requested" : unavailable ? "unavailable" : possiblyTruncated ? "possibly_truncated" : "loaded";
    return [name, { status, requested, loaded_records: requested && !unavailable ? loaded : null, row_limit: requested ? config.limit : null }];
  }));
  const requested = Object.values(sources).filter((source) => source.requested);
  const unavailable = requested.filter((source) => source.status === "unavailable").length;
  const truncated = requested.filter((source) => source.status === "possibly_truncated").length;
  return {
    status: unavailable ? "incomplete" : truncated ? "possibly_truncated" : requested.length ? "loaded" : "not_requested",
    requested_sources: requested.length,
    unavailable_sources: unavailable,
    possibly_truncated_sources: truncated,
    sources,
    interpretation: "Analytics describe only successfully loaded workspace records within the listed row limits. A not_requested or unavailable source is not evidence that its count or balance is zero. Possibly truncated sources may omit older records.",
  };
}
