import test from "node:test";
import assert from "node:assert/strict";
import { supportIntent, supportReply } from "../../../supabase/functions/_shared/assistant-support-tools.mjs";

test("ticket tools read or draft and require a typed ticket reference", () => {
  const ticketId = "aaaaaaaa-0000-4000-8000-000000000000";
  assert.deepEqual(supportIntent("Draft reply for ticket " + ticketId), { tool: "draft_reply", ticketId });
  assert.equal(supportIntent("Send reply for ticket " + ticketId), null);
  assert.equal(supportIntent("Summarize ticket wrong-id"), null);
  assert.match(supportReply("draft_reply", { subject: "Question" }, []), /review it before sending/);
});

test("ticket summaries describe recent customer messages and suggest priority without writing", () => {
  const ticket = { subject: "Payment issue", status: "open", priority: "normal", sla_due_at: "2000-01-01" };
  const messages = [{ sender_type: "customer", body: "I see a duplicate charge" }];
  assert.match(supportReply("summarize_ticket", ticket, messages), /Latest customer message/);
  assert.match(supportReply("suggest_priority", ticket, messages), /Suggested priority: High/);
  assert.equal(ticket.priority, "normal");
  assert.match(supportReply("summarize_ticket", null, []), /unavailable/);
});
