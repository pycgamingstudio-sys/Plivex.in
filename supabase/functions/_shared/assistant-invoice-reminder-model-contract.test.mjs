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
  const claim = readFileSync(new URL("../../migrations/20270102012800_claim_due_invoice_reminder.sql", import.meta.url), "utf8");
  assert.match(sweep, /admin\.rpc\("claim_due_invoice_reminder", \{ p_event_id: event\.id \}\)/);
  assert.match(claim, /i\.reminder_schedule_version is distinct from e\.schedule_version/i);
  assert.match(claim, /if coalesce\(due,0\)<=0 then\s*update public\.invoice_reminder_events set status='cancelled'/i);
  assert.match(sweep, /invoice\?\.action !== "send"/);
});
