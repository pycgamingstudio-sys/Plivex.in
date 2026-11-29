import test from "node:test";
import assert from "node:assert/strict";
import {
  validateGlobalStockAdjustmentAction,
  validateGlobalStockAdjustmentAgainstContext,
} from "../../../supabase/functions/_shared/assistant-global-stock-adjustment-validation.mjs";

const productId = "33333333-3333-4333-8333-333333333333";
const validAction = {
  type: "adjust_global_stock",
  payload: { product_id: productId, quantity_delta: -2.5, notes: "Physical count correction" },
};

test("validates bounded stock adjustments and requires an audit reason", () => {
  assert.deepEqual(validateGlobalStockAdjustmentAction(validAction), validAction);
  assert.equal(validateGlobalStockAdjustmentAction({ ...validAction, payload: { ...validAction.payload, quantity_delta: 0 } }), null);
  assert.equal(validateGlobalStockAdjustmentAction({ ...validAction, payload: { ...validAction.payload, quantity_delta: 0.12345 } }), null);
  assert.equal(validateGlobalStockAdjustmentAction({ ...validAction, payload: { ...validAction.payload, notes: "" } }), null);
});

test("checks current Main Workspace stock and blocks negative resulting quantities", () => {
  const context = {
    products: [{ id: productId, name: "Sugar", is_active: true }],
    stock_levels: [{ product_id: productId, quantity: 5 }],
  };
  assert.equal(validateGlobalStockAdjustmentAgainstContext(validAction, context).ok, true);
  const blocked = validateGlobalStockAdjustmentAgainstContext({
    ...validAction, payload: { ...validAction.payload, quantity_delta: -8 },
  }, context);
  assert.equal(blocked.reason, "insufficient_stock");
  assert.equal(blocked.available, 5);
});

test("fails closed when the current stock row is missing or the workspace context did not load", () => {
  const context = { products: [{ id: productId, name: "Sugar", is_active: true }], stock_levels: [] };
  assert.equal(validateGlobalStockAdjustmentAgainstContext(validAction, context).reason, "stock_context_unavailable");
  assert.equal(validateGlobalStockAdjustmentAgainstContext(validAction, null).reason, "stock_context_unavailable");
});
