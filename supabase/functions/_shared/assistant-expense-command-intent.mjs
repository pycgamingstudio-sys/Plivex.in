/** Detect an explicit request to create or record an expense, not an analytics mention. */
export function isExplicitExpenseCreateRequest(value = "") {
  const text = String(value || "").trim().slice(0, 2000);
  return /\b(?:add|create|save|record)\b[\s\S]{0,60}\b(?:an?\s+|the\s+|new\s+)?(?:business\s+)?expenses?\b/i.test(text)
    || /\bexpenses?\b[\s\S]{0,60}\b(?:add|create|save|record)\b/i.test(text)
    || /\b(?:kharcha|kharch)\b[\s\S]{0,50}\b(?:jod(?:o|na)?|add|bana(?:o|na)?|record|save)\b/i.test(text)
    || /\b(?:jod(?:o|na)?|add|bana(?:o|na)?|record|save)\b[\s\S]{0,50}\b(?:kharcha|kharch)\b/i.test(text);
}
