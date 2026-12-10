const COMPLETION_CLAIM = /\b(?:successfully\s+(?:saved|created|added|updated|sent|submitted)|(?:saved|created|added|updated|sent|submitted)\s+successfully|has\s+been\s+(?:saved|created|added|updated|sent|submitted)|(?:i|we)\s+(?:have\s+)?(?:saved|created|added|updated|sent|submitted)\b|done\s*[.!]?\s*(?:it'?s\s+)?(?:saved|created|added))\b/i;

export function verifyNovaResponse({ reply = "", pendingActionCount = 0 } = {}) {
  const safeReply = String(reply ?? "").trim();
  const count = Number.isInteger(pendingActionCount) && pendingActionCount > 0 ? pendingActionCount : 0;
  if (count > 0 && COMPLETION_CLAIM.test(safeReply)) {
    return {
      reply: "I’ve prepared this for your review. Nothing has been saved or sent yet. Please review the details and confirm to continue.",
      corrected: true,
      reason: "pending_action_cannot_be_reported_as_completed",
    };
  }
  return { reply: safeReply, corrected: false, reason: null };
}
