import test from "node:test";
import assert from "node:assert/strict";
import { buildAssistantBusinessAnalytics, groupNumericTotals } from "./assistant-business-analytics.mjs";

test("calculates overdue invoice aging without mixing monetary currencies", () => {
  const result = buildAssistantBusinessAnalytics({
    asOfDate: "2026-11-19",
    invoices: [
      { number: "A-1", status: "pending", due_date: "2026-11-18", total: 100, currency: "INR" },
      { number: "A-2", status: "sent", due_date: "2026-11-01", total: 100, currency: "USD" },
      { number: "A-3", status: "paid", due_date: "2026-11-01" },
      { number: "A-4", status: "pending", due_date: "2026-10-01", is_draft: true },
    ],
  });
  assert.deepEqual(result.receivables, {
    openInvoiceCount: 2,
    overdueInvoiceCount: 2,
    overdueAgeBuckets: { "1_7_days": 1, "8_30_days": 1, "over_30_days": 0 },
    oldestOverdueDays: 18,
  });
  assert.equal("totalOutstanding" in result.receivables, false);
});

test("uses per-item stock thresholds and returns bounded reorder candidates", () => {
  const result = buildAssistantBusinessAnalytics({
    stock: [
      { name: "Sugar", sku: "S-1", quantity: 2, low_stock: 5, unit: "kg" },
      { name: "Rice", sku: "R-1", quantity: 10, low_stock: 4, unit: "kg" },
      { name: "Tea", quantity: 0, low_stock: 0, unit: "packet" },
    ],
  });
  assert.equal(result.inventory.lowStockCount, 2);
  assert.deepEqual(result.inventory.lowStockItems.map((item) => item.name), ["Sugar", "Tea"]);
});

test("summarizes stock movement types and handles missing optional data", () => {
  const result = buildAssistantBusinessAnalytics({
    stockMovements: [{ movement_type: "receipt" }, { movement_type: "transfer" }, { movement_type: "receipt" }],
  });
  assert.equal(result.inventory.movementRecordCount, 3);
  assert.deepEqual(result.inventory.movementTypes, { receipt: 2, transfer: 1 });
  assert.equal(result.receivables.oldestOverdueDays, 0);
});

test("does not calculate overdue aging without a valid reference date", () => {
  const result = buildAssistantBusinessAnalytics({
    asOfDate: "today",
    invoices: [{ status: "pending", due_date: "2026-01-01" }],
  });
  assert.equal(result.receivables.openInvoiceCount, 1);
  assert.equal(result.receivables.overdueInvoiceCount, 0);
});

test("groups money by currency and never adds different currencies together", () => {
  
  const result = groupNumericTotals([
    { total: 1200, currency: "INR" },
    { total: 80, currency: "USD" },
    { total: 300, currency: "INR" },
  ], "total", "currency");
  assert.equal(result.total, null);
  assert.deepEqual(result.byGroup, { INR: 1500, USD: 80 });
  assert.equal(result.mixedGroups, true);
});

test("returns a grand total only when inventory quantities share one unit", () => {
  
  const mixed = groupNumericTotals([
    { quantity: 10, unit: "kg" },
    { quantity: 12, unit: "pcs" },
  ], "quantity", "unit");
  assert.equal(mixed.total, null);
  assert.deepEqual(mixed.byGroup, { KG: 10, PCS: 12 });
  const same = groupNumericTotals([{ quantity: 2, unit: "kg" }, { quantity: 3, unit: "kg" }], "quantity", "unit");
  assert.equal(same.total, 5);
});

test("does not report a total when currency or unit is missing", () => {
  
  const result = groupNumericTotals([{ total: 200 }], "total", "currency");
  assert.equal(result.total, null);
  assert.equal(result.mixedGroups, true);
});

test("identifies overdue open purchase orders without treating completed orders as late", () => {
  const result = buildAssistantBusinessAnalytics({
    asOfDate: "2026-11-19",
    purchaseOrders: [
      { supplier_name: "A", supplier_reference: "PO-1", status: "ordered", expected_date: "2026-11-10" },
      { supplier_name: "B", status: "received", expected_date: "2026-11-01" },
      { supplier_name: "C", status: "ordered", expected_date: "2026-11-25" },
    ],
  });
  assert.equal(result.purchasing.openOrderCount, 2);
  assert.equal(result.purchasing.overdueExpectedOrderCount, 1);
  assert.equal(result.purchasing.overdueOrders[0].daysOverdue, 9);
});

test("flags expired and soon-to-expire positive inventory batches", () => {
  const result = buildAssistantBusinessAnalytics({
    asOfDate: "2026-11-19",
    inventoryBatches: [
      { batch_number: "OLD", quantity: 4, expires_on: "2026-11-01" },
      { batch_number: "SOON", quantity: 2, expires_on: "2026-12-01" },
      { batch_number: "FAR", quantity: 5, expires_on: "2027-02-01" },
      { batch_number: "EMPTY", quantity: 0, expires_on: "2026-11-01" },
      { batch_number: "NO-DATE", quantity: 3, expires_on: null },
    ],
  });
  assert.equal(result.inventory.expiredBatchCount, 1);
  assert.equal(result.inventory.expiringWithin30DaysCount, 1);
  assert.equal(result.inventory.batchRecordCount, 5);
});

test("produces bounded operational insights without inventing financial amounts", () => {
  const result = buildAssistantBusinessAnalytics({
    asOfDate: "2026-11-19",
    invoices: [{ number: "INV-1", status: "pending", due_date: "2026-11-01" }],
    stock: [{ name: "Sugar", quantity: 1, low_stock: 5, unit: "kg" }],
    inventoryBatches: [{ batch_number: "OLD", quantity: 2, expires_on: "2026-11-01" }],
    purchaseOrders: [{ supplier_name: "A", status: "ordered", expected_date: "2026-11-01" }],
  });
  assert.deepEqual(result.insights.map((item) => item.type), [
    "overdue_receivables",
    "low_stock",
    "expired_inventory",
    "overdue_purchase_orders",
  ]);
  assert.equal(result.insights.find((item) => item.type === "expired_inventory").severity, "high");
  assert.equal(result.insights.some((item) => "amount" in item || "total" in item), false);
});

test("treats null financial values as missing and applies the documented stock threshold fallback", () => {
  const totals = groupNumericTotals([
    { total: null, currency: "INR" },
    { total: 50, currency: "INR" },
  ], "total", "currency");
  assert.deepEqual(totals.byGroup, { INR: 50 });
  const result = buildAssistantBusinessAnalytics({
    stock: [
      { name: "Missing threshold", quantity: 4, low_stock: null },
      { name: "Missing quantity", quantity: null, low_stock: 5 },
    ],
  });
  assert.equal(result.inventory.lowStockCount, 1);
  assert.equal(result.inventory.lowStockItems[0].threshold, 5);
});


test("builds monthly invoice and expense trends separately by currency", () => {
  const result = buildAssistantBusinessAnalytics({
    invoices: [
      { issue_date: "2026-10-03", total: 1000, currency: "INR", status: "paid" },
      { issue_date: "2026-10-21", total: 500, currency: "INR", status: "pending" },
      { issue_date: "2026-10-29", total: 70, currency: "USD", status: "sent" },
      { issue_date: "2026-10-30", total: 900, currency: "INR", status: "cancelled" },
      { issue_date: "2026-10-31", total: 800, currency: "INR", status: "pending", is_draft: true },
      { issue_date: "invalid", total: 999, currency: "INR", status: "paid" },
    ],
    expenses: [
      { date: "2026-10-02", amount: 200, currency_code: "INR" },
      { date: "2026-10-18", amount: 50, currency_code: "INR" },
      { date: "2026-10-19", amount: 12, currency_code: "USD" },
      { date: "2026-10-20", amount: 40 },
    ],
  });
  assert.deepEqual(result.sales.monthlyInvoiceTotals, [
    { month: "2026-10", currency: "INR", amount: 1500, recordCount: 2 },
    { month: "2026-10", currency: "USD", amount: 70, recordCount: 1 },
  ]);
  assert.deepEqual(result.expenses.monthlyRecordedExpenses, [
    { month: "2026-10", currency: "INR", amount: 250, recordCount: 2 },
    { month: "2026-10", currency: "UNKNOWN", amount: 40, recordCount: 1 },
    { month: "2026-10", currency: "USD", amount: 12, recordCount: 1 },
  ]);
  assert.match(result.sales.caveat, /not proof of collected cash/);
  assert.match(result.expenses.caveat, /payment status is not assumed/);
});

test("does not combine monthly invoice totals across different currencies or count cancelled invoices", () => {
  const result = buildAssistantBusinessAnalytics({
    invoices: [
      { issue_date: "2026-09-01", total: 100, currency: "INR", status: "paid" },
      { issue_date: "2026-09-02", total: 20, currency: "USD", status: "paid" },
      { issue_date: "2026-09-03", total: 500, currency: "INR", status: "cancelled" },
    ],
  });
  assert.equal(result.sales.monthlyInvoiceTotals.reduce((sum, row) => sum + row.amount, 0), 120);
  assert.deepEqual(result.sales.monthlyInvoiceTotals.map(row => row.currency), ["INR", "USD"]);
});


test("rejects impossible calendar dates in reference, invoice, PO and batch analytics", () => {
  const result = buildAssistantBusinessAnalytics({
    asOfDate: "2026-02-30",
    invoices: [{ number: "BAD-ASOF", status: "pending", due_date: "2026-02-01" }],
    purchaseOrders: [{ status: "ordered", expected_date: "2026-02-01" }],
    inventoryBatches: [{ quantity: 2, expires_on: "2026-02-01" }],
  });
  assert.equal(result.receivables.overdueInvoiceCount, 0);
  assert.equal(result.purchasing.overdueExpectedOrderCount, 0);
  assert.equal(result.inventory.expiredBatchCount, 0);
});

test("ignores impossible due, expected, expiry and monthly trend dates", () => {
  const result = buildAssistantBusinessAnalytics({
    asOfDate: "2026-03-01",
    invoices: [
      { number: "BAD-DUE", status: "pending", due_date: "2026-02-30", issue_date: "2026-02-30", total: 100, currency: "INR" },
      { number: "GOOD", status: "pending", due_date: "2026-02-28", issue_date: "2026-02-28", total: 50, currency: "INR" },
    ],
    expenses: [{ date: "2026-02-30", amount: 25, currency_code: "INR" }],
    purchaseOrders: [{ status: "ordered", expected_date: "2026-02-30" }],
    inventoryBatches: [{ quantity: 1, expires_on: "2026-02-30" }],
  });
  assert.equal(result.receivables.overdueInvoiceCount, 1);
  assert.equal(result.receivables.oldestOverdueDays, 1);
  assert.equal(result.purchasing.overdueExpectedOrderCount, 0);
  assert.equal(result.inventory.expiredBatchCount, 0);
  assert.deepEqual(result.sales.monthlyInvoiceTotals, [
    { month: "2026-02", currency: "INR", amount: 50, recordCount: 1 },
  ]);
  assert.deepEqual(result.expenses.monthlyRecordedExpenses, []);
});


test("respects boolean low-stock flags without treating booleans as numeric thresholds", () => {
  const result = buildAssistantBusinessAnalytics({
    stock: [
      { name: "Flagged", quantity: 12, low_stock: true },
      { name: "Not flagged", quantity: 0, low_stock: false },
      { name: "Default threshold", quantity: 4, low_stock: null },
      { name: "Configured threshold", quantity: 6, low_stock: 5 },
    ],
  });
  assert.deepEqual(result.inventory.lowStockItems.map((item) => item.name), ["Flagged", "Default threshold"]);
  assert.deepEqual(result.inventory.lowStockItems.map((item) => item.threshold), [5, 5]);
});

test("publishes governed business metric definitions with source, formula and interpretation", () => {
  const result = buildAssistantBusinessAnalytics({ asOfDate: "2026-11-19" });
  assert.deepEqual(Object.keys(result.metricDefinitions), [
    "monthlyInvoiceTotals",
    "monthlyRecordedExpenses",
    "openInvoiceCount",
    "overdueInvoiceCount",
    "lowStockCount",
    "overdueExpectedOrderCount",
  ]);
  for (const definition of Object.values(result.metricDefinitions)) {
    assert.ok(definition.source.length > 0);
    assert.ok(definition.formula.length > 0);
    assert.ok(definition.meaning.length > 0);
  }
  assert.match(result.metricDefinitions.monthlyInvoiceTotals.meaning, /not collected cash/);
  assert.match(result.metricDefinitions.lowStockCount.formula, /default to 5/);
});
