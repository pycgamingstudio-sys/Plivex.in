import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const manual = read("../../../supabase/functions/confirm-payment-reminder/index.ts");
const scheduler = read("../../../supabase/functions/sweep-invoice-reminders/index.ts");
const settings = read("../../../supabase/functions/set-invoice-reminder/index.ts");
const centre = read("../../components/invoice/ReminderCentre.jsx");
const history = read("../../pages/InvoiceHistory.jsx");
const salesTab = read("../../components/dashboard/SalesTab.jsx");

test("manual reminder confirmation supports the same configured Resend and Brevo providers as the scheduler", () => {
  assert.match(manual, /RESEND_API_KEY/);
  assert.match(manual, /BREVO_API_KEY/);
  assert.match(manual, /api\.brevo\.com\/v3\/smtp\/email/);
  assert.match(manual, /Idempotency-Key/);
  assert.match(scheduler, /api\.brevo\.com\/v3\/smtp\/email/);
  assert.match(scheduler, /plivex-invoice-reminder\//);
});

test("manual reminder send is workspace-scoped and atomically claims eligible events", () => {
  assert.match(manual, /eq\("workspace_id",profile\.workspace_id\)/);
  assert.match(manual, /in\("status",\["on_hold","scheduled","failed"\]\)/);
  assert.match(manual, /eq\("status","sending"\)/);
  assert.match(manual, /attempt_count/);
});

test("automatic reminders create a versioned five-stage schedule and cancel it when disabled", () => {
  for (const stage of ["before_due_2", "due_date", "overdue_3", "overdue_7", "overdue_15"]) {
    assert.ok(settings.includes(stage), "reminder stage: " + stage);
  }
  assert.match(settings, /reminder_schedule_version/);
  assert.match(settings, /status: addDays\(invoice\.due_date, offset\) < today \? "cancelled" : "scheduled"/);
  assert.match(settings, /"cancelled"/);
  assert.match(scheduler, /schedule_version/);
  assert.match(scheduler, /attempt_count/);
});

test("legacy invoice reminder uses the server-configured provider without transmitting stored SMTP credentials", () => {
  assert.match(salesTab, /amount: Number\(it\.total\)/);
  assert.match(salesTab, /currency: recordedCurrency\(it\)/);
  assert.doesNotMatch(salesTab, /appPassword|senderEmail/);
});

test("Sales invoice-card reminder action opens the email dialog before sending", () => {
  assert.match(salesTab, /status !== "Paid" && status !== "Paid · legacy" && <button onClick=\{\(\) => openReminder\(it\)\}/);
  assert.doesNotMatch(salesTab, /status === "Pending" && <button onClick=\{\(\) => sendReminder\(it\)\}/);
});

test("Sell reminder surfaces preserve explicit confirmation and history", () => {
  assert.match(centre, /Confirm that this customer has still NOT paid/);
  assert.match(centre, /confirm-payment-reminder/);
  assert.match(history, /Still unpaid · Send/);
  assert.match(history, /Reminder history/);
});
