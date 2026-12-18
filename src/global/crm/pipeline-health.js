const DAY_MS = 24 * 60 * 60 * 1000;

export function getPipelineDealRisks(deals = [], reportDeals = [], {
  today = new Date().toISOString().slice(0, 10),
  now = Date.now(),
  staleAfterDays = 14,
} = {}) {
  const summaries = new Map(reportDeals.map(deal => [deal.lead_id, deal]));
  return deals.flatMap(deal => {
    const summary = summaries.get(deal.lead_id);
    if (!summary || summary.kind !== "open") return [];
    if (deal.expected_close && deal.expected_close < today) {
      return [{ ...deal, ...summary, risk: "overdue" }];
    }
    const updatedAt = Date.parse(deal.updated_at || "");
    if (Number.isFinite(updatedAt) && now - updatedAt >= staleAfterDays * DAY_MS) {
      return [{ ...deal, ...summary, risk: "stale" }];
    }
    return [];
  });
}
