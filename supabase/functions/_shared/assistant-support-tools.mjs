const commands = Object.freeze({
  "draft reply for": "draft_reply",
  summarize: "summarize_ticket",
  "suggest priority for": "suggest_priority",
});

export function supportIntent(message) {
  const match = /^(draft reply for|summarize|suggest priority for) ticket ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[.!?]?$/i.exec(String(message || "").trim());
  return match ? { tool: commands[match[1].toLowerCase()], ticketId: match[2].toLowerCase() } : null;
}

const plain = value => String(value || "").replace(/[<>\[\]()`*_]/g, "").replace(/\s+/g, " ").slice(0, 300);

export function supportReply(tool, ticket, messages) {
  if (!ticket) return "This ticket is unavailable to your account.";
  const last = messages.find(message => message.sender_type === "customer");
  if (tool === "draft_reply") {
    return "Draft for review\n\nThanks for contacting us. We’re looking into your request and will update you here when we have more information.\n\nCopy this into the ticket and review it before sending.";
  }
  if (tool === "suggest_priority") {
    if (ticket.status === "resolved") return "The ticket is resolved. Review it only if the customer reopens it.";
    const highImpact = /\b(outage|cannot sign in|can't log in|unauthorized charge|duplicate charge)\b/i.test([ticket.subject,last?.body].join(" "));
    const missedSla = Date.parse(ticket.sla_due_at)<Date.now();
    return (highImpact ? "Suggested priority: High. The ticket mentions an outage, sign-in problem or disputed charge." :
      missedSla ? "Suggested priority: High. This ticket is past its response target." :
      "Keep the current priority unless the customer confirms a bigger impact.") + " Update the priority only after a human review.";
  }
  return "Ticket: " + plain(ticket.subject) + "\n\nStatus: " + plain(ticket.status) + " · Priority: " + plain(ticket.priority)
    + (last?.body ? "\n\nLatest customer message: " + plain(last.body) : "\n\nThere is no customer message in the recent thread.");
}
