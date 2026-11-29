import test from "node:test";
import assert from "node:assert/strict";
import { validateInvoiceReminderAction, validateInvoiceReminderAgainstContext } from "./assistant-invoice-reminder-validation.mjs";

const invoiceId = "11111111-1111-4111-8111-111111111111";
const action = { type: "set_invoice_reminders", payload: { invoice_id: invoiceId, enabled: true, language: "hi" } };
const context = { invoices: [{ id: invoiceId, number: "INV-01", status: "Pending", is_draft: false, due_date: "2026-12-10" }] };

test("validates reminder enable/disable action and language", () => {
  assert.deepEqual(validateInvoiceReminderAction(action).payload, { invoice_id: invoiceId, enabled: true, language: "hi" });
  assert.equal(validateInvoiceReminderAction({ ...action, payload: { invoice_id: invoiceId, enabled: false } }).payload.language, "en");
  assert.equal(validateInvoiceReminderAction({ ...action, payload: { invoice_id: "bad", enabled: true } }), null);
  assert.equal(validateInvoiceReminderAction({ ...action, payload: { invoice_id: invoiceId, enabled: "true" } }), null);
  assert.equal(validateInvoiceReminderAction({ ...action, payload: { invoice_id: invoiceId, enabled: true, language: "fr" } }), null);
});

test("enabling requires exact live unpaid non-draft invoice and a valid due date", () => {
  assert.equal(validateInvoiceReminderAgainstContext(action, context).ok, true);
  assert.equal(validateInvoiceReminderAgainstContext(action, {}).reason, "invoice_context_unavailable");
  assert.equal(validateInvoiceReminderAgainstContext(action, { invoices: [] }).reason, "invoice_not_found");
  assert.equal(validateInvoiceReminderAgainstContext(action, { invoices: [{ ...context.invoices[0], status: "Paid" }] }).reason, "invoice_not_remindable");
  assert.equal(validateInvoiceReminderAgainstContext(action, { invoices: [{ ...context.invoices[0], is_draft: true }] }).reason, "invoice_not_remindable");
  assert.equal(validateInvoiceReminderAgainstContext(action, { invoices: [{ ...context.invoices[0], due_date: "2026-02-30" }] }).reason, "due_date_required");
});

test("disabling reminders remains available for an exact invoice even if it is paid", () => {
  const disable = { type: "set_invoice_reminders", payload: { invoice_id: invoiceId, enabled: false } };
  assert.equal(validateInvoiceReminderAgainstContext(disable, { invoices: [{ id: invoiceId, status: "Paid" }] }).ok, true);
});
