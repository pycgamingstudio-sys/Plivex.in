import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateGlobalStockTransferAction, validateGlobalStockTransferAgainstContext } from "../../../supabase/functions/_shared/assistant-global-stock-transfer-validation.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const registry = read("../../../supabase/functions/_shared/assistant-tool-registry.mjs");
const chat = read("../../../supabase/functions/assistant-chat/index.ts");
const actionValidation = read("../../../supabase/functions/_shared/assistant-action-validation.mjs");
const confirm = read("../../../supabase/functions/assistant-confirm/index.ts");

const from = "11111111-1111-4111-8111-111111111111";
const to = "22222222-2222-4222-8222-222222222222";
const product = "33333333-3333-4333-8333-333333333333";
const validAction = { type: "transfer_global_stock", payload: { from_warehouse_id: from, to_warehouse_id: to, items: [{ product_id: product, quantity: 2 }], notes: "" } };

test("Nova validates Main Workspace stock transfers and rejects invalid quantities", () => {
  assert.deepEqual(validateGlobalStockTransferAction(validAction), validAction);
  assert.equal(validateGlobalStockTransferAction({ ...validAction, payload: { ...validAction.payload, to_warehouse_id: from } }), null);
  assert.equal(validateGlobalStockTransferAction({ ...validAction, payload: { ...validAction.payload, items: [{ product_id: product, quantity: 0 }] } }), null);
});

test("stock transfer requires live workspace stock and warehouse context", () => {
  const action = validateGlobalStockTransferAction(validAction);
  const context = {
    warehouses: [{ id: from, is_active: true }, { id: to, is_active: true }],
    products: [{ id: product, is_active: true }],
    warehouse_stock_levels: [{ warehouse_id: from, product_id: product, quantity: 5 }],
  };
  assert.equal(validateGlobalStockTransferAgainstContext(action, context).ok, true);
  assert.equal(validateGlobalStockTransferAgainstContext(action, { ...context, warehouse_stock_levels: [{ warehouse_id: from, product_id: product, quantity: 1 }] }).reason, "insufficient_loaded_stock");
});

test("Nova confirms transfer through the Main Workspace service and verifies ledger records", () => {
  assert.ok(registry.includes('transfer_global_stock: { module: "stock_transfers", approval: "user_confirmation"'));
  assert.match(actionValidation, /validateGlobalStockTransferAction/);
  assert.match(chat, /validateAssistantAction/);
  assert.match(confirm, /action: "transfer"/);
  assert.match(confirm, /global-part4/);
  assert.match(confirm, /transferRecord/);
  assert.match(confirm, /movements/);
});
