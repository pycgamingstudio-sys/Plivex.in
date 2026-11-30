import test from "node:test";
import assert from "node:assert/strict";
import { validateAssistantAction } from "./assistant-action-validation.mjs";

test("Nova action validation normalizes a minimal client draft", () => {
  const result = validateAssistantAction({ type: "create_client", payload: { name: "Acme", email: "billing@example.com" } });
  assert.equal(result.type, "create_client");
  assert.equal(result.payload.name, "Acme");
  assert.match(result.summary, /Acme/);
});

test("Nova action validation rejects incomplete or unsupported writes", () => {
  assert.equal(validateAssistantAction({ type: "create_client", payload: {} }), null);
  assert.equal(validateAssistantAction({ type: "create_expense", payload: { amount: 0 } }), null);
  assert.equal(validateAssistantAction({ type: "unknown_write", payload: {} }), null);
});

test("Nova action validation normalizes stock and quotation drafts without performing writes", () => {
  const stock = validateAssistantAction({ type: "create_stock", payload: { name: "Sugar", quantity: 50, unit: "kg", price: 50 } });
  assert.equal(stock.payload.quantity, 50);
  assert.equal(stock.payload.unit, "kg");
  const quotation = validateAssistantAction({ type: "create_quotation", payload: { client_name: "Acme", total: 500, items: [{ description: "Service", quantity: 1, rate: 500 }] } });
  assert.equal(quotation.payload.items.length, 1);
  assert.match(quotation.summary, /Acme/);
});
