const RECALL_CUE = /\b(?:remember|recall|previous(?:ly)?|earlier|last time|last conversation|previous chat|past conversation|we discussed|we talked about|what did we discuss|what did we talk about|what did i tell you|what did you tell me|you said before)\b|yaad|pichli baar|pichhle waqt|pichle waqt|pichhli chat|pichli chat|pehle bataya|pehle bola|pehle.{0,35}(?:bataya|bola|discuss)|maine pehle|humne pehle|hamne pehle|humne pichle|hamne pichle/i;

const RECALL_PREFIXES = [
  /^(?:can you|could you|please|tell me|show me)\s+/i,
  /^(?:what did we discuss|what did we talk about|what did i tell you|what did you tell me|what was discussed|what did we decide)\s*/i,
  /^(?:do you remember|can you remember|could you remember|please remember|recall)\s*/i,
  /^(?:humne|hamne)\s+(?:pehle|pichle|pichhli|pichli)\s+(?:baar|chat|conversation)?\s*/i,
];

function clean(value, maxLength) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function normalize(value) {
  return clean(value, 1200).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const MEMORY_STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "what", "when", "where", "which",
  "did", "does", "do", "we", "you", "i", "me", "my", "our", "your", "about", "earlier",
  "previous", "previously", "remember", "recall", "please", "tell", "show", "can", "could",
  "hai", "hain", "tha", "thi", "the", "kya", "kaise", "kab", "kahan", "humne", "hamne",
  "maine", "mujhe", "tumhe", "aapko", "pehle", "pichli", "pichle", "baar", "baat", "bata",
]);

function memoryTerms(value) {
  return [...new Set((clean(value, 1200).toLocaleLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])
    .filter((term) => !MEMORY_STOP_WORDS.has(term)))];
}

export function rankNovaMemoryContext(items, query, { limit = 18 } = {}) {
  if (!Array.isArray(items)) return [];
  const maxItems = Math.max(1, Math.min(30, Number(limit) || 18));
  const queryTerms = memoryTerms(query);
  const seen = new Set();
  const ranked = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const id = clean(item.id, 80);
    const scope = clean(item.scope, 20);
    const type = clean(item.memory_type, 80) || "business_context";
    const content = clean(item.content, 1200);
    if (!id || !content || !["personal", "workspace", "project"].includes(scope) || seen.has(id)) continue;
    seen.add(id);
    const terms = new Set(memoryTerms(content));
    const score = queryTerms.reduce((total, term) => total + (terms.has(term) ? 1 : 0), 0);
    const updatedAt = Date.parse(item.updated_at || "");
    ranked.push({
      scope,
      type,
      content,
      score,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
    });
  }

  ranked.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);
  return ranked.slice(0, maxItems).map(({ scope, type, content }) => ({ scope, type, content }));
}

export function isNovaConversationRecallRequest(value) {
  return RECALL_CUE.test(String(value ?? "").trim());
}

export function buildNovaConversationRecallQuery(value) {
  const original = clean(value, 1200);
  let query = original;
  for (const pattern of RECALL_PREFIXES) query = query.replace(pattern, "");
  query = query
    .replace(/\b(?:from our|in our|in the|from the)\s+(?:previous|past|last)\s+(?:chat|conversation)\b/gi, " ")
    .replace(/\b(?:last time|previously|earlier|before|about|regarding)\b/gi, " ")
    .replace(/(?:yaad hai|yaad dilao|yaad dilaao|pichli baar|pichhle waqt|pichle waqt|ke baare mein kya baat ki thi|ke bare mein kya baat hui thi)/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, "")
    .trim();
  return (query || original).slice(0, 240);
}

export function buildNovaConversationRecallContext(rows, { limit = 6, excludeText = "" } = {}) {
  if (!Array.isArray(rows)) return [];
  const maxItems = Math.max(1, Math.min(8, Number(limit) || 6));
  const excluded = normalize(excludeText);
  const seen = new Set();
  const result = [];

  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const messageId = clean(row.message_id, 80);
    const snippet = clean(row.snippet, 240);
    const normalizedSnippet = normalize(snippet);
    if (!messageId || !snippet || seen.has(messageId)) continue;
    if (excluded && (normalizedSnippet === excluded || normalizedSnippet.startsWith(excluded) || excluded.startsWith(normalizedSnippet))) continue;
    seen.add(messageId);
    const timestamp = Date.parse(row.message_created_at || "");
    result.push({
      source_id: messageId,
      conversation_id: clean(row.conversation_id, 80) || null,
      conversation_title: clean(row.title, 120) || "Untitled conversation",
      snippet,
      created_at: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null,
    });
    if (result.length >= maxItems) break;
  }

  return result;
}
