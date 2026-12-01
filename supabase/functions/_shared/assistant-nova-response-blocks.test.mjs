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
  assert.equal(result.blocks[0].type, "chart");
  assert.match(result.blocks[0].title, /INR/);
});
