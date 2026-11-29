import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaAnalyticsDataCoverage } from "./assistant-analytics-data-coverage.mjs";

test("distinguishes loaded analytics sources from sources not requested", () => {
  const result = buildNovaAnalyticsDataCoverage({
    plan: { invoices: true, expenses: false, inventory: true, purchasing: false },
    counts: { invoices: 12, stock: 4, stock_movements: 0, inventory_batches: 2 },
  });
  assert.equal(result.status, "loaded");
  assert.equal(result.sources.invoices.status, "loaded");
  assert.equal(result.sources.expenses.status, "not_requested");
  assert.equal(result.sources.stock_movements.status, "loaded");
  assert.match(result.interpretation, /not evidence that its count or balance is zero/);
});

test("marks query failures unavailable instead of representing them as empty data", () => {
  const result = buildNovaAnalyticsDataCoverage({
    plan: { invoices: true, expenses: true },
    errors: ["invoices"],
    counts: { expenses: 0 },
  });
  assert.equal(result.status, "incomplete");
  assert.equal(result.sources.invoices.status, "unavailable");
  assert.equal(result.sources.invoices.loaded_records, null);
  assert.equal(result.sources.expenses.status, "loaded");
  assert.equal(result.sources.expenses.loaded_records, 0);
});

test("flags capped datasets as potentially truncated", () => {
  const result = buildNovaAnalyticsDataCoverage({
    plan: { invoices: true, purchasing: true },
    counts: { invoices: 250, purchase_orders: 100, purchase_order_items: 499, purchase_receipts: 0 },
  });
  assert.equal(result.status, "possibly_truncated");
  assert.equal(result.sources.invoices.status, "possibly_truncated");
  assert.equal(result.sources.purchase_orders.status, "possibly_truncated");
  assert.equal(result.sources.purchase_order_items.status, "loaded");
});

test("reports not requested when no analytics query ran", () => {
  const result = buildNovaAnalyticsDataCoverage();
  assert.equal(result.status, "not_requested");
  assert.equal(result.requested_sources, 0);
});
