import test from "node:test";
import assert from "node:assert/strict";
import { buildInventoryIntelligence } from "./inventory-intelligence.js";

const now = new Date("2026-12-18T00:00:00Z");
const movement = (id, quantity, daysAgo = 1, type = "sales_dispatch") => ({
  id, stock_id: "stock-1", quantity_delta: quantity, movement_type: type,
  created_at: new Date(now.getTime() - daysAgo * 86400000).toISOString(),
});

test("reorder forecast uses recent sales dispatch and existing low-stock threshold", () => {
  const result = buildInventoryIntelligence({
    now, stock: [{ id: "stock-1", name: "Widget", quantity: 4, low_stock: 5, purchase_cost: 2 }],
    movements: [movement("m1", -10), movement("m2", -5, 5)],
  });
  assert.equal(result.reorder[0].sold30, 15);
  assert.equal(result.reorder[0].suggested, 16);
  assert.equal(result.reorder[0].daysCover, 8);
});

test("supplier intelligence counts overdue open orders and computes ordered value", () => {
  const result = buildInventoryIntelligence({
    now, suppliers: [{ id: "supplier-1", supplier_name: "Acme" }],
    orders: [{ id: "po-1", supplier_id: "supplier-1", status: "sent", expected_date: "2026-12-01" }],
    orderItems: [{ purchase_order_id: "po-1", quantity_ordered: 3, unit_cost: 12 }],
  });
  assert.equal(result.supplierStats[0].overdueCount, 1);
  assert.equal(result.supplierStats[0].value, 36);
  assert.equal(result.openOrders, 1);
});

test("anomaly detector flags unusually large negative movements but ignores ordinary samples", () => {
  const result = buildInventoryIntelligence({
    now, stock: [{ id: "stock-1", name: "Widget" }],
    movements: [movement("a", -2), movement("b", -2, 2), movement("c", -3, 3), movement("d", -2, 4), movement("e", -30, 5)],
  });
  assert.deepEqual(result.anomalies.map((item) => item.id), ["e"]);
});

test("older movements and non-sales movements do not inflate the 30-day demand forecast", () => {
  const result = buildInventoryIntelligence({
    now, stock: [{ id: "stock-1", quantity: 2, low_stock: 0 }],
    movements: [movement("old", -100, 60), movement("adjustment", -50, 2, "stock_adjustment")],
  });
  assert.equal(result.reorder.length, 0);
  assert.equal(result.recentCount, 2);
});
