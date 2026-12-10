import test from "node:test";
import assert from "node:assert/strict";
import { verifyNovaResponse } from "./assistant-response-verification.mjs";

test("prevents a pending action from being described as already completed", () => {
  const result = verifyNovaResponse({ reply: "Client created successfully.", pendingActionCount: 1 });
  assert.equal(result.corrected, true);
  assert.match(result.reply, /Nothing has been saved or sent yet/);
});

test("preserves ordinary answers and confirmed historical statements when no action is pending", () => {
  const reply = "Your previous invoice was saved successfully yesterday.";
  assert.equal(verifyNovaResponse({ reply, pendingActionCount: 0 }).reply, reply);
  assert.equal(verifyNovaResponse({ reply: "Here is your sales summary.", pendingActionCount: 2 }).corrected, false);
});

test("does not treat invalid pending-action counts as actionable state", () => {
  assert.equal(verifyNovaResponse({ reply: "Saved successfully.", pendingActionCount: -1 }).corrected, false);
  assert.equal(verifyNovaResponse({ reply: "Saved successfully.", pendingActionCount: 1.5 }).corrected, false);
});
