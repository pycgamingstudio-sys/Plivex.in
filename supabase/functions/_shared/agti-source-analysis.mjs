const MAX_EXCERPT_CHARS = 1800;
const MAX_SIGNALS = 8;
const TAX_TERMS = [
  "tax", "gst", "vat", "sales tax", "rate", "threshold", "effective date",
  "notification", "circular", "amendment", "regulation", "revenue", "customs",
  "withholding", "corporate tax", "income tax", "place of supply"
];

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function toPlainText(document) {
  return decodeEntities(String(document || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[\t\r ]+/g, " ")
    .replace(/\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function makeExcerpt(text) {
  const lower = text.toLowerCase();
  const positions = TAX_TERMS.map((term) => lower.indexOf(term)).filter((index) => index >= 0).sort((a, b) => a - b);
  const start = positions.length ? Math.max(0, positions[0] - 240) : 0;
  return text.slice(start, start + MAX_EXCERPT_CHARS).trim();
}

function uniqueMatches(text, pattern) {
  return [...new Set([...text.matchAll(pattern)].map((match) => match[0].trim()))].slice(0, MAX_SIGNALS);
}

/**
 * Extracts a bounded public-source excerpt and transparent lexical signals.
 * It does not interpret law, infer a tax rate change, or approve publication.
 */
export function analyzeAgtiSourceChange(document) {
  const text = toPlainText(document).slice(0, 100_000);
  const title = (String(document || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  const excerpt = makeExcerpt(text);
  const lower = excerpt.toLowerCase();
  const matchedKeywords = TAX_TERMS.filter((term) => lower.includes(term)).slice(0, MAX_SIGNALS);
  const possibleRates = uniqueMatches(excerpt, /\b\d{1,2}(?:\.\d{1,2})?\s?%/g);
  const possibleDates = uniqueMatches(excerpt, /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/gi);
  const noticeReferences = uniqueMatches(excerpt, /\b(?:notification|circular|order|act|rule)\s*(?:no\.?|number)?\s*[A-Z0-9./()_-]{2,32}/gi);
  const candidateType = possibleRates.length ? "possible_rate_reference"
    : possibleDates.length ? "possible_effective_date_reference"
      : noticeReferences.length ? "official_notice_reference"
        : matchedKeywords.length ? "tax_related_content_change" : "general_content_change";
  return {
    title,
    excerpt,
    signals: {
      version: "agti-lexical-v1",
      candidateType,
      matchedKeywords,
      possibleRates,
      possibleDates,
      noticeReferences,
      limitation: "Lexical signals only. Verify the cited official notice and jurisdiction; no tax rule is changed or approved."
    }
  };
}
