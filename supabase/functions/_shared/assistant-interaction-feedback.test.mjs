import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNovaInteractionFeedback } from "./assistant-interaction-feedback.mjs";

const conversationId = "11111111-1111-4111-8111-111111111111";
const messageId = "22222222-2222-4222-8222-222222222222";

test("normalizes scoped positive and negative feedback with bounded reason codes", () => {
  assert.deepEqual(normalizeNovaInteractionFeedback({ conversationId, messageId, feedback: "positive" }), {
    ok: true, feedback: { conversationId, messageId, feedback: "positive", reasonCode: null },
  });
  assert.equal(normalizeNovaInteractionFeedback({ conversationId, messageId, feedback: "negative", reasonCode: "incorrect" }).ok, true);
});

test("rejects malformed identities, unsupported feedback and unbounded reason codes", () => {
  assert.equal(normalizeNovaInteractionFeedback({ conversationId: "bad", messageId, feedback: "positive" }).error, "INVALID_FEEDBACK");
  assert.equal(normalizeNovaInteractionFeedback({ conversationId, messageId, feedback: "neutral" }).error, "INVALID_FEEDBACK");
  assert.equal(normalizeNovaInteractionFeedback({ conversationId, messageId, feedback: "negative", reasonCode: "free text" }).error, "INVALID_FEEDBACK_REASON");
  assert.equal(normalizeNovaInteractionFeedback({ conversationId, messageId, feedback: "positive", reasonCode: "other" }).error, "UNEXPECTED_FEEDBACK_REASON");
});
