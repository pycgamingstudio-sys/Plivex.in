import test from "node:test";
import assert from "node:assert/strict";
import { classifyNovaScheduledPrompt, nextNovaRunAt } from "./nova-schedule-utils.mjs";

test("frontend schedule guard accepts reports but rejects write actions", () => {
  assert.equal(classifyNovaScheduledPrompt("Show me yesterday sales summary"), "sales");
  assert.equal(classifyNovaScheduledPrompt("Pending invoices report"), "pending_invoices");
  assert.equal(classifyNovaScheduledPrompt("Overdue invoices report"), "overdue_invoices");
  assert.equal(classifyNovaScheduledPrompt("Add expense for Yash"), null);
  assert.equal(classifyNovaScheduledPrompt("Create an invoice and show sales"), null);
});

test("frontend schedule calculator preserves Asia/Kolkata local time", () => {
  const task = { schedule_kind: "daily", timezone: "Asia/Kolkata", metadata: { localTime: "09:00" } };
  assert.equal(nextNovaRunAt(task, new Date("2026-11-30T02:00:00.000Z")), "2026-11-30T03:30:00.000Z");
});
