/**
 * Currency-safe, read-only business analytics for the assistant context.
 * Counts and operational flags are preferred over cross-currency monetary totals.
 */
const finite = (value, fallback = 0) => {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

function isValidCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetween(later, earlier) {
  if (!isValidCalendarDate(later) || !isValidCalendarDate(earlier)) return null;
  const a = Date.parse(later + "T00:00:00Z");
  const b = Date.parse(earlier + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.floor((a - b) / 86400000);
}

/**
 * Groups numeric totals by currency, unit or another explicit measurement key.
 * A grand total is exposed only when all rows share exactly one key.
 */
export function groupNumericTotals(items = [], valueField, groupField) {
  const byGroup = items.reduce((totals, item) => {
    const key = String(item?.[groupField] || "UNKNOWN").toUpperCase();
    const value = finite(item?.[valueField], NaN);
    if (Number.isFinite(value)) totals[key] = (totals[key] || 0) + value;
    return totals;
  }, {});
  const keys = Object.keys(byGroup);
  return {
    total: keys.length === 0 ? 0 : (keys.length === 1 && keys[0] !== "UNKNOWN" ? byGroup[keys[0]] : null),
    byGroup,
    mixedGroups: keys.length > 1 || keys.includes("UNKNOWN"),
  };
}

/**
 * Monthly invoice/expense trend rows grouped by currency. No cross-currency
 * grand total is produced; invalid dates are excluded and unknown currencies
 * remain explicitly labelled rather than being silently treated as a currency.
 */
function monthlyCurrencyTrend(items, { dateField, valueField, currencyField, include }) {
  const grouped = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (include && !include(item)) continue;
    const date = String(item?.[dateField] || "");
    if (!isValidCalendarDate(date)) continue;
    const month = date.slice(0, 7);
    const currency = String(item?.[currencyField] || "UNKNOWN").trim().toUpperCase() || "UNKNOWN";
    const amount = finite(item?.[valueField], NaN);
    if (!Number.isFinite(amount)) continue;
    const key = month + "|" + currency;
    const current = grouped.get(key) || { month, currency, amount: 0, recordCount: 0 };
    current.amount += amount;
    current.recordCount += 1;
    grouped.set(key, current);
  }
  return [...grouped.values()].sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency)).slice(-36);
}

/**
 * @param {{
 *   invoices?: Array<Record<string, unknown>>,
 *   expenses?: Array<Record<string, unknown>>,
 *   stock?: Array<Record<string, unknown>>,
 *   stockMovements?: Array<Record<string, unknown>>,
 *   purchaseOrders?: Array<Record<string, unknown>>,
 *   inventoryBatches?: Array<Record<string, unknown>>,
 *   asOfDate?: string
 * }} input
 */
export function buildAssistantBusinessAnalytics(input = {}) {
  const { invoices = [], expenses = [], stock = [], stockMovements = [], purchaseOrders = [], inventoryBatches = [], asOfDate } = input;
  const validDate = isValidCalendarDate(asOfDate);
  const openInvoices = invoices.filter((item) => {
    const status = String(item?.status || "").toLowerCase();
    return !item?.is_draft && !["paid", "cancelled", "void", "written_off"].includes(status);
  });
  const overdue = validDate ? openInvoices.map((item) => ({
    invoice: String(item?.number || ""),
    dueDate: String(item?.due_date || ""),
    daysOverdue: daysBetween(asOfDate, String(item?.due_date || "")),
  })).filter((item) => item.daysOverdue !== null && item.daysOverdue > 0) : [];
  const lowStock = stock.filter((item) => {
    const quantity = finite(item?.quantity, NaN);
    const configured = item?.low_stock;
    if (!Number.isFinite(quantity) || configured === false) return false;
    if (configured === true) return true;
    const threshold = configured === null || configured === undefined || configured === ""
      ? 5 : finite(configured, NaN);
    return Number.isFinite(threshold) && quantity <= threshold;
  }).slice(0, 50).map((item) => ({
    name: String(item?.name || ""),
    sku: String(item?.sku || ""),
    quantity: finite(item?.quantity),
    threshold: typeof item?.low_stock === "number" && Number.isFinite(item.low_stock) ? item.low_stock : 5,
    unit: String(item?.unit || ""),
  }));
  const openPurchaseOrders = purchaseOrders.filter((order) =>
    !["received", "cancelled", "closed"].includes(String(order?.status || "").toLowerCase())
  );
  const overduePurchaseOrders = validDate ? openPurchaseOrders.filter((order) => {
    const expectedDate = String(order?.expected_date || "");
    return Boolean(expectedDate) && daysBetween(asOfDate, expectedDate) > 0;
  }) : [];
  const positiveBatches = inventoryBatches.filter((batch) => finite(batch?.quantity, 0) > 0);
  const expiredBatches = validDate ? positiveBatches.filter((batch) => {
    const expiry = String(batch?.expires_on || "");
    return isValidCalendarDate(expiry) && daysBetween(asOfDate, expiry) > 0;
  }) : [];
  const expiringBatches = validDate ? positiveBatches.filter((batch) => {
    const expiry = String(batch?.expires_on || "");
    if (!isValidCalendarDate(expiry)) return false;
    const daysUntilExpiry = daysBetween(expiry, asOfDate);
    return daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry <= 30;
  }) : [];
  const insights = [];
  if (overdue.length) insights.push({
    type: "overdue_receivables",
    severity: "medium",
    count: overdue.length,
    title: "Overdue invoices need review",
    recommendation: "Review the overdue invoice list and follow up through the normal customer process.",
  });
  if (lowStock.length) insights.push({
    type: "low_stock",
    severity: "medium",
    count: lowStock.length,
    title: "Some stock items are at or below their reorder threshold",
    recommendation: "Review low-stock items and plan replenishment using verified supplier and purchase-order details.",
  });
  if (expiredBatches.length) insights.push({
    type: "expired_inventory",
    severity: "high",
    count: expiredBatches.length,
    title: "Positive-quantity inventory batches are past their expiry date",
    recommendation: "Review and isolate expired batches according to the workspace's inventory policy before any sale or use.",
  });
  if (expiringBatches.length) insights.push({
    type: "expiring_inventory",
    severity: "medium",
    count: expiringBatches.length,
    title: "Inventory batches expire within 30 days",
    recommendation: "Review expiry dates and stock rotation plans.",
  });
  if (overduePurchaseOrders.length) insights.push({
    type: "overdue_purchase_orders",
    severity: "medium",
    count: overduePurchaseOrders.length,
    title: "Purchase orders are past their expected date",
    recommendation: "Review outstanding purchase orders and confirm delivery status with the supplier.",
  });
  const movementTypes = stockMovements.reduce((counts, item) => {
    const type = String(item?.movement_type || "unknown").slice(0, 40);
    counts[type] = (counts[type] || 0) + 1;
    return counts;
  }, {});
  const monthlyInvoices = monthlyCurrencyTrend(invoices, {
    dateField: "issue_date", valueField: "total", currencyField: "currency",
    include: (item) => !item?.is_draft && !["cancelled", "void", "written_off"].includes(String(item?.status || "").toLowerCase()),
  });
  const monthlyExpenses = monthlyCurrencyTrend(expenses, {
    dateField: "date", valueField: "amount", currencyField: "currency_code",
  });
  return {
    metricDefinitions: {
      monthlyInvoiceTotals: {
        source: "non-draft invoices excluding cancelled, void and written-off records",
        formula: "sum invoice total grouped by issue month and currency",
        meaning: "issued invoice value only; not collected cash or recognized accounting revenue",
      },
      monthlyRecordedExpenses: {
        source: "loaded expense records with valid dates and explicit or unknown currency",
        formula: "sum recorded expense amount grouped by expense month and currency",
        meaning: "recorded expense value; payment status and cash outflow are not assumed",
      },
      openInvoiceCount: {
        source: "loaded invoices excluding drafts, paid, cancelled, void and written-off records",
        formula: "count of remaining invoice records",
        meaning: "record count only; not an outstanding monetary balance",
      },
      overdueInvoiceCount: {
        source: "open invoices with a valid due date before the supplied as-of date",
        formula: "count of invoices where days overdue is greater than zero",
        meaning: "overdue record count only; does not infer payment risk or amount",
      },
      lowStockCount: {
        source: "loaded stock records with a valid quantity",
        formula: "configured low-stock flag, or quantity at/below the item's threshold; missing thresholds default to 5",
        meaning: "reorder signal; not a purchase recommendation or stock valuation",
      },
      overdueExpectedOrderCount: {
        source: "open purchase orders with a valid expected date before the supplied as-of date",
        formula: "count of open orders whose expected date has passed",
        meaning: "delivery follow-up signal; not proof of supplier breach",
      },
    },
    insights,
    sales: {
      monthlyInvoiceTotals: monthlyInvoices,
      caveat: "Invoice totals by issue month are not proof of collected cash or recognized accounting revenue.",
    },
    expenses: {
      monthlyRecordedExpenses: monthlyExpenses,
      caveat: "Expense totals reflect loaded expense records and are grouped by currency; payment status is not assumed.",
    },
    receivables: {
      openInvoiceCount: openInvoices.length,
      overdueInvoiceCount: overdue.length,
      overdueAgeBuckets: {
        "1_7_days": overdue.filter((item) => item.daysOverdue <= 7).length,
        "8_30_days": overdue.filter((item) => item.daysOverdue >= 8 && item.daysOverdue <= 30).length,
        "over_30_days": overdue.filter((item) => item.daysOverdue > 30).length,
      },
      oldestOverdueDays: overdue.length ? Math.max(...overdue.map((item) => item.daysOverdue)) : 0,
    },
    purchasing: {
      openOrderCount: openPurchaseOrders.length,
      overdueExpectedOrderCount: overduePurchaseOrders.length,
      overdueOrders: overduePurchaseOrders.slice(0, 30).map((order) => ({
        supplier: String(order?.supplier_name || ""),
        reference: String(order?.supplier_reference || order?.id || ""),
        expectedDate: String(order?.expected_date || ""),
        daysOverdue: daysBetween(asOfDate, String(order?.expected_date || "")),
      })),
    },
    inventory: {
      lowStockCount: lowStock.length,
      lowStockItems: lowStock,
      movementRecordCount: stockMovements.length,
      movementTypes,
      batchRecordCount: inventoryBatches.length,
      expiredBatchCount: expiredBatches.length,
      expiringWithin30DaysCount: expiringBatches.length,
    },
    caveats: [
      "Receivables are counts only; monetary values are intentionally not combined across currencies.",
      "Monthly invoice and expense trends are limited to successfully loaded records and remain separated by currency.",
      "Only loaded records are analyzed. The caller must disclose context limits and unavailable modules.",
      "Low-stock flags use each item's configured threshold, defaulting to 5 only when no threshold is present.",
    ],
  };
}
