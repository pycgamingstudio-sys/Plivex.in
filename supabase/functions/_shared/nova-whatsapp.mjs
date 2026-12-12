const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function makeLinkCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), value => alphabet[value & 31]).join("");
}

export function parseLinkText(text) {
  if (typeof text !== "string") return null;
  const words = text.normalize("NFKC").trim();
  if (/^(hello|hey|hi)[.!]?$/i.test(words)) return "";
  if (!/^(?:(?:hello|hey|hi)\b[\s,!:.-]*)?l(?:i(?:n(?:k)?)?)?(?=\s|[:#-]|$)/i.test(words)) return null;
  const match = /^(?:(?:hello|hey|hi)\b[\s,!:.-]*)?link\b[\s:#-]*([\sA-Z0-9-]{1,40})[.!]?$/i.exec(words);
  const candidate = match?.[1].replace(/[\s-]/g, "").toUpperCase() || "";
  return candidate.length === 8 && [...candidate].every(character => alphabet.includes(character)) ? candidate : "";
}

export function readWhatsAppTextEnvelope(message) {
  const text = typeof message?.text?.body === "string" ? message.text.body.trim().slice(0, 1200) : "";
  const code = parseLinkText(text);
  const untrusted = message?.context?.forwarded === true || message?.context?.frequently_forwarded === true
    || (message?.type !== "interactive" && Boolean(message?.context?.id));
  return { text, linkAttempt: code !== null, code: untrusted ? null : code, untrusted };
}

export function validMediaSize(size) {
  return Number.isSafeInteger(Number(size)) && Number(size) > 0 && Number(size) <= 4 * 1024 * 1024;
}

export async function channelDigest(secret, namespace, value) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(namespace + ":" + value));
  return Array.from(new Uint8Array(bytes), item => item.toString(16).padStart(2, "0")).join("");
}

export function validMediaBytes(bytes, mime) {
  if (mime === "image/jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return [137,80,78,71,13,10,26,10].every((value, index) => bytes[index] === value);
  return mime === "application/pdf" && [37,80,68,70,45].every((value, index) => bytes[index] === value);
}

// WhatsApp only displays fixed messages or numeric, allow-listed extraction fields.
export function normalizeExtraction(value) {
  const category = ["payment", "supplier_bill", "business_card"].includes(value?.kind) ? value.kind : "unknown";
  const amount = typeof value?.amount === "number" && Number.isFinite(value.amount) && value.amount > 0 && value.amount < 1e10 ? value.amount : null;
  return {
    kind: category,
    amount,
    currency: /^(INR|USD|GBP|AED|CAD|AUD|SGD)$/.test(value?.currency || "") ? value.currency : null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(value?.date || "") ? value.date : null,
    time: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value?.time || "") ? value.time : null,
    direction: ["paid", "received"].includes(value?.direction) ? value.direction : null,
    confidence: ["high", "medium", "low"].includes(value?.confidence) ? value.confidence : "low",
    party: typeof value?.party === "string" ? value.party.replace(/[0-9]/g, "").replace(/[\r\n]/g, " ").trim().slice(0, 120) : null,
    reference: typeof value?.reference === "string" && /^[A-Z0-9-]{6,50}$/i.test(value.reference) && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(value.reference) ? value.reference.toUpperCase() : null,
    suggested_category: category === "supplier_bill" ? "Supplier bill" : category === "business_card" ? "Lead" : value?.direction === "received" ? "Receipt" : category === "payment" ? "Expense" : null,
  };
}
