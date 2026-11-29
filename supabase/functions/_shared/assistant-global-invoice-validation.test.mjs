import test from "node:test";
import assert from "node:assert/strict";
import { validateGlobalInvoiceDraftAction, validateGlobalInvoiceDraftAgainstContext } from "./assistant-global-invoice-validation.mjs";

const clientId = "11111111-1111-4111-8111-111111111111";
const productId = "22222222-2222-4222-8222-222222222222";
const action = {
  type: "create_global_invoice",
  payload: {
    client_id: clientId, currency_code: "INR", issue_date: "2026-11-29", due_date: "2026-12-14",
    items: [{ description: "Consulting", quantity: 2, unit_price: 500, discount: 50 }],
  },
};

test("validates a draft invoice with bounded line items and exact currency", () => {
  const result = validateGlobalInvoiceDraftAction(action);
  assert.equal(result.type, "create_global_invoice");
  assert.equal(result.payload.items[0].discount, 50);
  assert.equal(result.payload.tax_context, null);
});

test("rejects malformed dates, quantities, prices, discounts, IDs and line counts", () => {
  for (const patch of [
    { issue_date: "2026-02-30" }, { due_date: "2026-11-01" }, { currency_code: "INR!" },
    { client_id: "not-a-uuid" }, { items: [] },
    { items: [{ description: "bad", quantity: 0, unit_price: 10 }] },
    { items: [{ description: "bad", quantity: 1, unit_price: 10, discount: 11 }] },
    { items: [{ description: "bad", quantity: 1, unit_price: 10, product_id: "bad" }] },
  ]) {
    const payload = { ...action.payload, ...patch };
    assert.equal(validateGlobalInvoiceDraftAction({ type: action.type, payload }), null);
  }
});

test("requires explicit tax evidence when a tax context is supplied", () => {
  assert.equal(validateGlobalInvoiceDraftAction({ ...action, payload: { ...action.payload, tax_context: { tax_mode: "standard" } } }), null);
  const noTax = validateGlobalInvoiceDraftAction({ ...action, payload: { ...action.payload, tax_context: { tax_mode: "no_tax", no_tax_confirmed: true } } });
  assert.equal(noTax.payload.tax_context.no_tax_confirmed, true);
});

test("context validation requires an exact active client and matching Main Workspace currency", () => {
  const context = { global_workspace: true, currency_code: "INR", clients: [{ id: clientId, name: "Acme", is_active: true }] };
  assert.equal(validateGlobalInvoiceDraftAgainstContext(action, context).ok, true);
  assert.equal(validateGlobalInvoiceDraftAgainstContext(action, { ...context, currency_code: "USD" }).reason, "workspace_currency_mismatch");
  assert.equal(validateGlobalInvoiceDraftAgainstContext(action, { ...context, clients: [] }).reason, "client_not_found");
  assert.equal(validateGlobalInvoiceDraftAgainstContext(action, { ...context, global_workspace: false }).reason, "client_context_unavailable");
});

test("product references are accepted only when the exact active product is in context", () => {
  const withProduct = { ...action, payload: { ...action.payload, items: [{ description: "Item", quantity: 1, unit_price: 100, product_id: productId }] } };
  const context = { global_workspace: true, currency_code: "INR", clients: [{ id: clientId, name: "Acme" }], products: [{ id: productId, is_active: true }] };
  assert.equal(validateGlobalInvoiceDraftAgainstContext(withProduct, context).ok, true);
  assert.equal(validateGlobalInvoiceDraftAgainstContext(withProduct, { ...context, products: [] }).reason, "product_context_unavailable");
});
