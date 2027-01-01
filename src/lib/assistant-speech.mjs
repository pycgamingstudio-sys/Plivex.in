export function getAssistantSpeechLanguage(value, fallbackLanguage = "en-IN") {
  const text = String(value ?? "");
  const hasDevanagari = [...text].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint >= 0x0900 && codePoint <= 0x097f;
  });
  if (hasDevanagari) return "hi-IN";
  const tokens = text.toLowerCase().match(/[a-z]+/g) || [];
  const romanHindi = new Set([
    "aap", "aapka", "aapki", "aapke", "apna", "apni", "apne",
    "mera", "meri", "mere", "hamara", "hamari", "hamare", "mujhe", "humein",
    "hai", "hain", "tha", "thi", "the", "kya", "kaise", "kyun", "kab",
    "dikhao", "batao", "samjhao", "banao", "kar", "karo", "karna", "kardo",
    "chahiye", "kitna", "kitne", "kitni", "abhi", "kal", "aaj", "nahi", "nahin",
    "accha", "achha", "thik", "theek", "kripya", "dhanyavaad",
  ]);
  const strongRomanHindi = new Set([
    "mujhe", "humein", "dikhao", "batao", "samjhao", "banao", "karo", "karna",
    "chahiye", "hamara", "hamari", "hamare", "mera", "meri", "mere",
  ]);
  const hindiMatches = tokens.filter((token) => romanHindi.has(token));
  if (hindiMatches.some((token) => strongRomanHindi.has(token)) || hindiMatches.length >= 2) return "hi-IN";
  const fallback = String(fallbackLanguage || "en-IN").trim();
  if (fallback.toLowerCase().startsWith("hi")) return "hi-IN";
  if (fallback.toLowerCase().startsWith("en")) return "en-IN";
  return fallback || "en-IN";
}

export function normalizeAssistantSpeechText(value, maxLength = 4000) {
  const limit = Number.isFinite(maxLength) ? Math.max(0, Math.min(12000, Math.floor(maxLength))) : 4000;
  return String(value ?? "").replaceAll(String.fromCharCode(0), "").trim().slice(0, limit);
}

export function mergeAssistantVoiceTranscript(baseDraft, results) {
  const base = String(baseDraft ?? "").trimEnd();
  const transcript = Array.from(results || [], (result) => String(result?.[0]?.transcript ?? "").trim()).filter(Boolean).join(" ");
  return [base, transcript].filter(Boolean).join(" ");
}

// Preserve each recognition segment. Only offer alternatives the browser actually heard.
export function voiceChoices(results) {
  const parts = Array.from(results || [], result =>
    Array.from(result || [], item => String(item?.transcript ?? "").trim()).slice(0,3));
  if (!parts.length || parts.some(part => !part[0])) return [];
  const first = parts.map(part => part[0]);
  const choices = new Set([first.join(" ")]);
  for (const [index, part] of parts.entries()) {
    for (const alternative of part.slice(1)) {
      if (alternative) choices.add(first.map((word,i) => i === index ? alternative : word).join(" "));
      if (choices.size === 3) return [...choices];
    }
  }
  return [...choices];
}
