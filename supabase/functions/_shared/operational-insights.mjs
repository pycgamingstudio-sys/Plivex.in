const finite = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const dateKey = (value) => String(value || "").slice(0, 10);
const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00Z"));
const monthKey = (value) => dateKey(value).slice(0, 7);
const monthStart = (year, monthOffset) => {
  const date = new Date(Date.UTC(year, monthOffset, 1));
  return date.toISOString().slice(0, 7);
};
const daysBetween = (from, to) => Math.floor((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * @param {{
 *  invoices?: Array<Record<string, any>>, expenses?: Array<Record<string, any>>,
 *  stock?: Array<Record<string, any>>, leads?: Array<Record<string, any>>,
 *  purchaseOrders?: Array<Record<string, any>>, inventoryBatches?: Array<Record<string, any>>,
 *  leadActivities?: Array<Record<string, any>>, asOf?: string,
 *  expenseAnomalyMultiple?: number, fallingSalesThreshold?: number
 * }} input
 */
export function buildWorkspaceOperationalInsights({
  invoices = [], expenses = [], stock = [], leads = [], purchaseOrders = [], inventoryBatches = [], leadActivities = [],
  asOf = new Date().toISOString().slice(0, 10), expenseAnomalyMultiple = 1.5,
  fallingSalesThreshold = 20,
} = {}) {
  if (!validDate(asOf)) throw new TypeError("A valid as-of date is required.");
  const today = asOf;
  const now = new Date(today + "T12:00:00Z");
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const currentMonth = monthStart(year, month);
  const insights = [];

  const lowStock = (Array.isArray(stock) ? stock : []).flatMap((item) => {
    const quantity = finite(item.quantity);
    const threshold = finite(item.low_stock);
    return quantity !== null && threshold !== null && quantity <= threshold
      ? [{ name: String(item.name || "Unnamed item"), sku: String(item.sku || ""), quantity, threshold, unit: String(item.unit || "") }]
      : [];
  });
  const positiveBatches = (Array.isArray(inventoryBatches) ? inventoryBatches : []).filter((batch) => finite(batch.quantity) > 0);
  const expiredBatches = positiveBatches.filter((batch) => validDate(dateKey(batch.expires_on)) && dateKey(batch.expires_on) < today);
  const expiringBatches = positiveBatches.filter((batch) => {
    const expiry = dateKey(batch.expires_on);
    return validDate(expiry) && expiry >= today && daysBetween(today, expiry) <= 30;
  });
  if (expiredBatches.length) insights.push({
    id: "expired_inventory", type: "expired_inventory", severity: "high", count: expiredBatches.length,
    title: "Inventory batches are past expiry",
    summary: expiredBatches.slice(0, 5).map((batch) => String(batch.batch_number || "Batch") + " (" + dateKey(batch.expires_on) + ")").join(", "),
    recommendation: "Review and isolate expired batches according to the workspace inventory policy before any sale or use.",
    action: "Review expiring inventory",
  });
  if (expiringBatches.length) insights.push({
    id: "expiring_inventory", type: "expiring_inventory", severity: "medium", count: expiringBatches.length,
    title: "Inventory batches expire within 30 days",
    summary: expiringBatches.slice(0, 5).map((batch) => String(batch.batch_number || "Batch") + " (" + dateKey(batch.expires_on) + ")").join(", "),
    recommendation: "Review expiry dates and stock rotation plans before replenishing these items.",
    action: "Review expiring inventory",
  });

  if (lowStock.length) insights.push({
    id: "low_stock", type: "low_stock", severity: "high", count: lowStock.length,
    title: "Stock needs replenishment",
    summary: lowStock.slice(0, 5).map((item) => item.name + " (" + item.quantity + " " + item.unit + ")").join(", "),
    recommendation: "Review reorder quantities and supplier lead times before creating a purchase order.",
    action: "Review inventory",
  });

  const openInvoices = (Array.isArray(invoices) ? invoices : []).filter((item) =>
    !item.is_draft && !["paid", "cancelled", "canceled", "void", "written_off"].includes(String(item.status || "").toLowerCase())
  );
  const overdueInvoices = openInvoices.flatMap((item) => {
    const due = dateKey(item.due_date);
    if (!validDate(due) || due >= today) return [];
    const days = daysBetween(due, today);
    return [{ number: String(item.number || "Invoice"), days }];
  }).sort((a, b) => b.days - a.days);
  if (overdueInvoices.length) insights.push({
    id: "overdue_invoices", type: "overdue_invoices", severity: overdueInvoices.some((x) => x.days > 30) ? "high" : "medium",
    count: overdueInvoices.length, title: "Customer payments are overdue",
    summary: overdueInvoices.slice(0, 5).map((item) => item.number + " (" + item.days + " days)").join(", "),
    recommendation: "Review balances and send a reminder only after checking recent receipts and customer communication history.",
    action: "Review receivables",
  });

  const openOrders = (Array.isArray(purchaseOrders) ? purchaseOrders : []).filter((item) =>
    !["received", "cancelled", "canceled", "closed", "completed"].includes(String(item.status || "").toLowerCase())
  );
  const lateOrders = openOrders.flatMap((item) => {
    const due = dateKey(item.expected_date);
    if (!validDate(due) || due >= today) return [];
    return [{ supplier: String(item.supplier_name || "Supplier"), reference: String(item.supplier_reference || item.id || "PO"), days: daysBetween(due, today) }];
  }).sort((a, b) => b.days - a.days);
  if (lateOrders.length) insights.push({
    id: "overdue_purchase_orders", type: "overdue_purchase_orders", severity: "medium",
    count: lateOrders.length, title: "Supplier deliveries are late",
    summary: lateOrders.slice(0, 5).map((item) => item.reference + " · " + item.supplier + " (" + item.days + " days)").join(", "),
    recommendation: "Confirm delivery status with suppliers and update expected dates before planning stock availability.",
    action: "Review purchasing",
  });

  const overdueFollowUps = (Array.isArray(leads) ? leads : []).flatMap((lead) => {
    const due = lead.next_follow_up_at ? new Date(lead.next_follow_up_at) : null;
    if (!due || !Number.isFinite(due.getTime()) || due.toISOString().slice(0, 10) >= today) return [];
    return [{ name: String(lead.name || lead.company || "Lead"), due: due.toISOString().slice(0, 10) }];
  });
  const overdueTasks = (Array.isArray(leadActivities) ? leadActivities : []).flatMap((activity) => {
    const due = activity.due_at ? new Date(activity.due_at) : null;
    if (!due || !Number.isFinite(due.getTime()) || activity.completed_at || due.toISOString().slice(0, 10) >= today) return [];
    return [{ due: due.toISOString().slice(0, 10), title: String(activity.body || activity.activity_type || "CRM task") }];
  });
  if (overdueTasks.length) insights.push({
    id: "overdue_tasks", type: "overdue_tasks", severity: "medium", count: overdueTasks.length,
    title: "Assigned business tasks are overdue",
    summary: overdueTasks.slice(0, 5).map((task) => task.title.slice(0, 70) + " (" + task.due + ")").join(", "),
    recommendation: "Review the task owner and latest activity, then reassign or reschedule the task.",
    action: "Review pending tasks",
  });

  if (overdueFollowUps.length) insights.push({
    id: "overdue_followups", type: "overdue_followups", severity: "medium", count: overdueFollowUps.length,
    title: "Sales follow-ups are waiting",
    summary: overdueFollowUps.slice(0, 5).map((item) => item.name + " (" + item.due + ")").join(", "),
    recommendation: "Review the lead's latest activity and assign the next follow-up to the responsible team member.",
    action: "Review CRM tasks",
  });

  const expenseRows = (Array.isArray(expenses) ? expenses : []).filter((item) => !["cancelled","canceled","void"].includes(String(item.status || "").toLowerCase()) && validDate(dateKey(item.date)) && finite(item.amount) !== null && String(item.currency_code || "").trim());
  const currencies = [...new Set(expenseRows.map((item) => String(item.currency_code).toUpperCase()))];
  const currentMonthDays = month === 11 ? 31 : new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const elapsedDays = Math.max(1, now.getUTCDate());
  for (const currency of currencies) {
    const currentSpend = expenseRows.filter((item) => String(item.currency_code).toUpperCase() === currency && monthKey(item.date) === currentMonth)
      .reduce((sum, item) => sum + finite(item.amount), 0);
    const priorKeys = Array.from({ length: 3 }, (_, index) => monthStart(year, month - index - 1));
    const priorSpend = priorKeys.map((key) => expenseRows.filter((item) => String(item.currency_code).toUpperCase() === currency && monthKey(item.date) === key)
      .reduce((sum, item) => sum + finite(item.amount), 0));
    const priorTotal = priorSpend.reduce((sum, value) => sum + value, 0);
    if (priorTotal <= 0) continue;
    const average = priorTotal / 3;
    const projected = currentSpend / elapsedDays * currentMonthDays;
    if (average > 0 && projected >= average * expenseAnomalyMultiple) {
      insights.push({
        id: "expense_spike_" + currency.toLowerCase(), type: "unusual_expenses", severity: projected >= average * 2 ? "high" : "medium",
        count: 1, currency, amount: round2(projected), baseline: round2(average),
        title: "Expense run-rate is above its recent baseline",
        summary: currency + " " + round2(projected).toLocaleString("en") + " projected this month vs " + currency + " " + round2(average).toLocaleString("en") + " 3-month average",
        recommendation: "Check newly recorded expenses, duplicates and one-off purchases; this is a run-rate estimate, not a confirmed overspend.",
        action: "Review expenses",
      });
    }
  }

  const invoiceRows = (Array.isArray(invoices) ? invoices : []).filter((item) =>
    !item.is_draft && !["cancelled", "canceled", "void", "written_off"].includes(String(item.status || "").toLowerCase()) &&
    validDate(dateKey(item.issue_date)) && finite(item.total) !== null && String(item.currency || "").trim()
  );
  const previousMonths = Array.from({ length: 4 }, (_, index) => monthStart(year, month - index - 1));
  const salesCurrencies = [...new Set(invoiceRows.map((item) => String(item.currency).toUpperCase()))];
  for (const currency of salesCurrencies) {
    const totals = previousMonths.map((key) => invoiceRows.filter((item) => String(item.currency).toUpperCase() === currency && monthKey(item.issue_date) === key)
      .reduce((sum, item) => sum + finite(item.total), 0));
    if (totals.slice(1).every((value) => value === 0)) continue;
    const lastMonth = totals[0];
    const baseline = totals.slice(1).reduce((sum, value) => sum + value, 0) / 3;
    if (baseline > 0 && lastMonth <= baseline * (1 - fallingSalesThreshold / 100)) {
      insights.push({
        id: "falling_sales_" + currency.toLowerCase(), type: "falling_sales", severity: lastMonth <= baseline * 0.6 ? "high" : "medium",
        count: 1, currency, amount: round2(lastMonth), baseline: round2(baseline),
        title: "Sales are below the recent monthly average",
        summary: currency + " " + round2(lastMonth).toLocaleString("en") + " last month vs " + currency + " " + round2(baseline).toLocaleString("en") + " prior 3-month average",
        recommendation: "Compare lead conversion, repeat orders and lost opportunities before changing prices or spending.",
        action: "Review sales trend",
      });
    }
  }

  const severityRank = { high: 0, medium: 1, low: 2 };
  return insights.sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || a.type.localeCompare(b.type));
}
