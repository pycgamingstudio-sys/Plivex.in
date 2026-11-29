import test from "node:test";
import assert from "node:assert/strict";
import { validateGlobalRecordUpdateAction, validateGlobalRecordUpdateAgainstContext } from "./assistant-global-record-update-validation.mjs";

const clientId = "11111111-1111-4111-8111-111111111111";
const productId = "22222222-2222-4222-8222-222222222222";

test("validates bounded client updates and rejects unsupported or invalid fields", () => {
  const action = { type: "update_global_client", payload: { client_id: clientId, values: { email: "billing@example.com", status: "active" } } };
  assert.deepEqual(validateGlobalRecordUpdateAction(action).payload.values, { email: "billing@example.com", status: "active" });
  for (const values of [{}, { password: "x" }, { email: "bad" }, { status: "deleted" }, { name: "" }]) {
    assert.equal(validateGlobalRecordUpdateAction({ ...action, payload: { client_id: clientId, values } }), null);
  }
});

test("validates product updates and workspace currency", () => {
  const action = { type: "update_global_product", payload: { product_id: productId, values: { sale_price: 125.5, currency_code: "INR", is_active: true } } };
  assert.equal(validateGlobalRecordUpdateAction(action).payload.values.sale_price, 125.5);
  const context = { products: [{ id: productId, name: "Sugar" }], currency_code: "INR" };
  assert.equal(validateGlobalRecordUpdateAgainstContext(action, context).ok, true);
  assert.equal(validateGlobalRecordUpdateAgainstContext(action, { ...context, currency_code: "USD" }).reason, "workspace_currency_mismatch");
  assert.equal(validateGlobalRecordUpdateAgainstContext(action, { ...context, products: [] }).reason, "product_not_found");
});

test("requires exact target records from live Main Workspace context", () => {
  const clientAction = { type: "update_global_client", payload: { client_id: clientId, values: { phone: "+911234567890" } } };
  assert.equal(validateGlobalRecordUpdateAgainstContext(clientAction, { clients: [{ id: clientId, name: "Acme" }] }).ok, true);
  assert.equal(validateGlobalRecordUpdateAgainstContext(clientAction, { clients: [] }).reason, "client_not_found");
  assert.equal(validateGlobalRecordUpdateAgainstContext(clientAction, {}).reason, "client_context_unavailable");
});
