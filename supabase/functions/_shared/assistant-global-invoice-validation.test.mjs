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

test("requires country-specific evidence for tax-calculated US, Canada and India drafts", () => {
  const standardTax = {
    tax_mode: "standard", registration_confirmed: true, place_of_supply_confirmed: true,
    tax_category_confirmed: true, tax_category: "standard-rated", place_of_supply: "US",
    price_mode: "exclusive",
  };
  const usAction = { ...action, payload: { ...action.payload, currency_code: "USD", tax_context: standardTax } };
  const baseContext = { global_workspace: true, currency_code: "USD", country_code: "US", clients: [{ id: clientId, name: "Acme" }] };
  assert.equal(validateGlobalInvoiceDraftAgainstContext(usAction, baseContext).reason, "tax_evidence_incomplete");
  assert.equal(validateGlobalInvoiceDraftAgainstContext({ ...usAction, payload: { ...usAction.payload, tax_context: { ...standardTax, destination_jurisdiction: { state: "CA" }, collection_obligation_attested: true } } }, baseContext).ok, true);

  const caAction = { ...action, payload: { ...action.payload, currency_code: "CAD", tax_context: { ...standardTax, place_of_supply: "ON", destination_jurisdiction: { province: "ON" } } } };
  assert.equal(validateGlobalInvoiceDraftAgainstContext(caAction, { ...baseContext, currency_code: "CAD", country_code: "CA" }).reason, "tax_evidence_incomplete");

  const inAction = { ...action, payload: { ...action.payload, tax_context: { ...standardTax, place_of_supply: "IN" } } };
  assert.equal(validateGlobalInvoiceDraftAgainstContext(inAction, { ...baseContext, country_code: "IN", currency_code: "INR" }).reason, "tax_evidence_incomplete");
});
