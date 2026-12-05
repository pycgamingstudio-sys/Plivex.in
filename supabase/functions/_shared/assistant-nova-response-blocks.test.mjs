import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaResponseBlocks } from "./assistant-nova-response-blocks.mjs";

const context = {
  unavailableModules: [],
  summaries: { invoices: { loadedRecords: 3 }, stock: { lowStockCount: 1 } },
  records: { invoices: [{ number: "INV-1", client_name: "Acme", due_date: "2026-11-01", total: 1200, currency: "INR", status: "pending" }], stock: [] },
  businessAnalytics: {
    inventory: { lowStockCount: 1, lowStockItems: [{ name: "Sugar", sku: "S-1", quantity: 2, threshold: 5, unit: "kg" }] },
    receivables: { openInvoiceCount: 1, overdueInvoiceCount: 1 },
    sales: { monthlyInvoiceTotals: [{ month: "2026-11", currency: "INR", amount: 1200, recordCount: 1 }] },
    expenses: { monthlyRecordedExpenses: [] },
  },
};

test("low stock blocks are built from verified workspace analytics", () => {
  const result = buildNovaResponseBlocks({ userText: "low stock dikhao", liveContext: context });
  assert.equal(result.blocks[0].type, "kpis");
  assert.equal(result.blocks[1].type, "table");
  assert.deepEqual(result.blocks[1].rows[0], ["Sugar", "S-1", "2", "5", "kg"]);
  assert.ok(result.suggestions.length <= 4);
});

test("pending invoice table uses only loaded records and verified counts", () => {
  const result = buildNovaResponseBlocks({ userText: "pending invoices kitne hain?", liveContext: context });
  assert.equal(result.blocks[0].type, "kpis");
  assert.equal(result.blocks[1].type, "table");
  assert.equal(result.blocks[1].rows[0][0], "INV-1");
});

test("does not invent blocks when analytics or required module is unavailable", () => {
  assert.deepEqual(buildNovaResponseBlocks({ userText: "low stock dikhao", liveContext: {} }), { blocks: [], suggestions: [] });
  const result = buildNovaResponseBlocks({ userText: "low stock dikhao", liveContext: { ...context, unavailableModules: ["stock"] } });
  assert.deepEqual(result, { blocks: [], suggestions: [] });
});

test("monthly sales chart keeps currency explicit", () => {
  const result = buildNovaResponseBlocks({ userText: "sales summary", liveContext: context });
  const chart = result.blocks.find((block) => block.type === "chart");
  assert.ok(chart);
  assert.match(chart.title, /INR/);
});

test("verified Global workspace analytics produce currency-safe cards and charts", () => {
  const globalBusinessContext = {
    business_analytics: { ok: true, verified: true, expenses: { monthly: [] } },
    sales_analytics: [{ month: "2026-11-01", currency: "AUD", sales_minor: 12500, invoice_count: 2 }],
    receivables_analytics: [{ currency: "AUD", open_invoice_count: 3, overdue_invoice_count: 1 }],
    inventory_analytics: { low_stock_count: 2 },
    products: [{ id: "p1", name: "Rice", sku: "R-1" }],
    stock_levels: [{ product_id: "p1", quantity: 2, reorder_level: 5 }],
  };
  const result = buildNovaResponseBlocks({ userText: "low stock dikhao sales summary", globalBusinessContext });
  assert.ok(result.blocks.some((block) => block.type === "table" && block.rows[0][0] === "Rice"));
  assert.ok(result.blocks.some((block) => block.type === "chart" && block.title.includes("AUD")));
  assert.ok(result.suggestions.length <= 4);
});

test("an operations review shows only verified issues with positive counts", () => {
  const globalBusinessContext = { business_analytics: { ok: true, verified: true, insights: [
    { type: "overdue_receivables", count: 3 },
    { type: "expired_inventory", count: "2" },
    { type: "low_stock", count: 0 },
    { type: "overdue_purchase_orders", count: null },
    { type: "unsupported", count: 99 },
  ] } };
  const result = buildNovaResponseBlocks({ operationsReview: true, globalBusinessContext });
  assert.deepEqual(result.blocks[0].items, [
    { label: "Expired inventory batches", value: "2", tone: "down" },
    { label: "Overdue invoices", value: "3", tone: "down" },
  ]);
  globalBusinessContext.business_analytics.verified = false;
  assert.deepEqual(buildNovaResponseBlocks({ operationsReview: true, globalBusinessContext }).blocks, []);
});
