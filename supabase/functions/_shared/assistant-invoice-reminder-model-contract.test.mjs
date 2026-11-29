import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../assistant-chat/index.ts", import.meta.url), "utf8");
const confirm = readFileSync(new URL("../assistant-confirm/index.ts", import.meta.url), "utf8");
const reminder = readFileSync(new URL("../set-invoice-reminder/index.ts", import.meta.url), "utf8");
const sweep = readFileSync(new URL("../sweep-invoice-reminders/index.ts", import.meta.url), "utf8");

test("Nova exposes reminder scheduling only with an exact invoice ID, boolean and language", () => {
  assert.match(chat, /"set_invoice_reminders"/);
  assert.match(chat, /enabled:\{type:"BOOLEAN"\}/);
  assert.match(chat, /language:\{type:"STRING"\}/);
  assert.match(chat, /client_email,client_id,issue_date,due_date,status,subtotal,tax_value,total,currency,is_draft,reminder_enabled,reminder_schedule_version/);
});

test("confirmation invokes the existing reminder service and verifies saved schedule version", () => {
  assert.match(confirm, /functions\.invoke\("set-invoice-reminder"/);
  assert.match(confirm, /scheduleVersion/);
  assert.match(confirm, /reminder_schedule_version/);
  assert.match(confirm, /verified/);
});

test("reminder service enforces workspace role, unpaid invoice, due date, email and provider configuration", () => {
  assert.match(reminder, /\["admin", "manager", "accountant"\]/);
  assert.match(reminder, /invoice\.status === "Paid" \|\| invoice\.status === "Cancelled" \|\| invoice\.is_draft/);
  assert.match(reminder, /!invoice\.due_date/);
  assert.match(reminder, /BREVO_API_KEY/);
  assert.match(reminder, /RESEND_API_KEY/);
  assert.match(reminder, /MAIL_FROM/);
});

test("scheduler rejects stale schedule versions so repeated settings cannot send old events", () => {
  assert.match(sweep, /Number\(invoice\.reminder_schedule_version \|\| 0\) !== Number\(event\.schedule_version \|\| 0\)/);
});
