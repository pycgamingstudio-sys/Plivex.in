const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REASONS = new Set(["incorrect", "incomplete", "unclear", "not_relevant", "other"]);

export function normalizeNovaInteractionFeedback(input = {}) {
  const conversationId = String(input.conversationId ?? "").trim();
  const messageId = String(input.messageId ?? "").trim();
  const feedback = String(input.feedback ?? "").trim();
  const reasonCode = String(input.reasonCode ?? "").trim() || null;
  if (!UUID.test(conversationId) || !UUID.test(messageId) || !["positive", "negative"].includes(feedback)) {
    return { ok: false, error: "INVALID_FEEDBACK" };
  }
  if (reasonCode && !REASONS.has(reasonCode)) return { ok: false, error: "INVALID_FEEDBACK_REASON" };
  if (feedback === "positive" && reasonCode) return { ok: false, error: "UNEXPECTED_FEEDBACK_REASON" };
  return { ok: true, feedback: { conversationId, messageId, feedback, reasonCode } };
}
