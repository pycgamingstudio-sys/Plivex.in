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
    { issue_date: "2026-02-30" }, { due_date: "2026-11-01" }, { currency_code: "INR!" }, { currency_code: "EUR" },
    { client_id: "not-a-uuid" }, { items: [] },
    { items: [{ description: "bad", quantity: 0, unit_price: 10 }] },
    { items: [{ description: "bad", quantity: 1, unit_price: 10, discount: 11 }] },
    { items: [{ description: "bad", quantity: 1, unit_price: 10, product_id: "bad" }] },
  ]) {
    const payload = { ...action.payload, ...patch };
    assert.equal(validateGlobalInvoiceDraftAction({ type: action.type, payload }), null);
  }
});

test("rejects all model-supplied tax assessments so invoice drafts remain tax-unassessed", () => {
  for (const tax_context of [
    { tax_mode: "standard", registration_confirmed: true, place_of_supply_confirmed: true, tax_category_confirmed: true, tax_category: "standard-rated", place_of_supply: "IN", price_mode: "exclusive" },
    { tax_mode: "no_tax", no_tax_confirmed: true },
  ]) {
    assert.equal(validateGlobalInvoiceDraftAction({ ...action, payload: { ...action.payload, tax_context } }), null);
  }
});
