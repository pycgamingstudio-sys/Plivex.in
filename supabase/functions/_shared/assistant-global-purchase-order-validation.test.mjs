import test from "node:test";
import assert from "node:assert/strict";
import { validateGlobalPurchaseOrderAction, validateGlobalPurchaseOrderAgainstContext } from "./assistant-global-purchase-order-validation.mjs";

const supplierId = "11111111-1111-4111-8111-111111111111";
const productId = "22222222-2222-4222-8222-222222222222";
const action = { type: "create_global_purchase_order", payload: {
  supplier_id: supplierId, currency_code: "INR", expected_date: "2026-12-10",
  items: [{ product_id: productId, quantity: 2.5, unit_cost: 12.34 }],
} };
const context = { global_workspace: true, currency_code: "INR",
  suppliers: [{ id: supplierId, name: "Supplier A" }],
  products: [{ id: productId, name: "Sugar", currency_code: "INR", is_active: true }] };

test("validates and converts Global purchase-order line costs to minor units", () => {
  const validated = validateGlobalPurchaseOrderAction(action);
  assert.equal(validated.payload.items[0].unit_cost_minor, 1234);
  assert.equal(validated.payload.items[0].quantity, 2.5);
  assert.equal(validated.payload.expected_date, "2026-12-10");
});

test("rejects duplicate products, invalid quantities, fractional minor units and unsupported fields", () => {
  const invalid = [
    { ...action, payload: { ...action.payload, items: [] } },
    { ...action, payload: { ...action.payload, items: [{ ...action.payload.items[0], quantity: 0 }] } },
    { ...action, payload: { ...action.payload, items: [{ ...action.payload.items[0], unit_cost: 12.345 }] } },
    { ...action, payload: { ...action.payload, items: [action.payload.items[0], action.payload.items[0]] } },
    { ...action, payload: { ...action.payload, expected_date: "2026-02-30" } },
    { ...action, payload: { ...action.payload, supplier_id: "not-a-uuid" } },
  ];
  for (const item of invalid) assert.equal(validateGlobalPurchaseOrderAction(item), null);
});

test("requires exact live supplier, active products and the saved workspace currency", () => {
  assert.equal(validateGlobalPurchaseOrderAgainstContext(action, context).ok, true);
  assert.equal(validateGlobalPurchaseOrderAgainstContext(action, {}).reason, "supplier_context_unavailable");
  assert.equal(validateGlobalPurchaseOrderAgainstContext(action, { ...context, suppliers: [] }).reason, "supplier_not_found");
  assert.equal(validateGlobalPurchaseOrderAgainstContext(action, { ...context, products: [] }).reason, "product_not_found");
  assert.equal(validateGlobalPurchaseOrderAgainstContext(action, { ...context, currency_code: "USD" }).reason, "workspace_currency_mismatch");
  assert.equal(validateGlobalPurchaseOrderAgainstContext(action, { ...context, products: [{ id: productId, currency_code: "USD", is_active: true }] }).reason, "product_currency_mismatch");
});
