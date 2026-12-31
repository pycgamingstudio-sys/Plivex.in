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
  const body = typeof message?.text?.body === "string" ? message.text.body.trim() : "";
  if (body.length > 1200) return {text:"",linkAttempt:false,code:null,untrusted:true,tooLong:true};
  const text = body;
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
    phone: category === "business_card" && /^\+?[1-9][0-9]{7,14}$/.test(value?.phone || "") ? value.phone : null,
    reference: typeof value?.reference === "string" && /^[A-Z0-9-]{6,50}$/i.test(value.reference) && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(value.reference) ? value.reference.toUpperCase() : null,
    suggested_category: category === "supplier_bill" ? "Supplier bill" : category === "business_card" ? "Lead" : value?.direction === "received" ? "Receipt" : category === "payment" ? "Expense" : null,
  };
}

export function reviewWhatsAppExtraction(raw) {
  const fields = normalizeExtraction(raw);
  const date = fields.date && new Date(`${fields.date}T00:00:00Z`);
  if (!date || date.toJSON()?.slice(0, 10) !== fields.date) fields.date = null;
  if (fields.amount !== null && Math.abs(fields.amount * 100 - Math.round(fields.amount * 100)) > 0.0001) fields.amount = null;
  const potentiallyPrivate = /[\p{C}]|\b[A-Z]{5}\d{4}[A-Z]\b|(?:\d[ -]?){12,19}|https?:|ignore (?:all|previous)|system prompt/iu;
  if (typeof raw?.party !== "string" || potentiallyPrivate.test(raw.party) || !/\p{L}/u.test(fields.party || "")) fields.party = null;
  if (fields.kind === "payment" && raw?.reference_type !== "transaction") fields.reference = null;
  if (fields.kind === "supplier_bill") {
    fields.direction = null;
    const reference = typeof raw.reference === "string" && raw.reference_type === "invoice" ? raw.reference.trim() : "";
    fields.reference = /^[A-Z0-9][A-Z0-9/-]{0,49}$/i.test(reference) && !potentiallyPrivate.test(reference) ? reference.toUpperCase() : null;
  }
  if (fields.kind === "business_card") {
    Object.assign(fields, { amount: null, currency: null, date: null, time: null, direction: null, reference: null });
    if (!fields.party || !fields.phone) fields.confidence = "low";
  } else if (fields.kind === "unknown" || !fields.amount || !fields.currency || !fields.date ||
    (fields.kind === "payment" && (!fields.direction || raw?.payment_status !== "completed")) ||
    (fields.kind === "supplier_bill" && (!fields.party || !fields.reference))) {
    fields.confidence = "low";
  } else if ((!fields.party || !fields.reference) && fields.confidence === "high") {
    fields.confidence = "medium";
  }
  fields.suggested_category = fields.kind === "supplier_bill" ? "Supplier bill" : fields.kind === "business_card" ? "Lead"
    : fields.kind === "payment" && fields.direction === "received" ? "Receipt" : fields.kind === "payment" && fields.direction === "paid" ? "Expense" : null;
  return fields;
}

export function parseWhatsAppBusinessDraft(text) {
  const command = text.match(/^(?:nova\s+)?(?:add\s+|create\s+)?(lead|note|expense)(?:\s+banao)?\s*:\s*(.+)$/iu);
  if (!command) {
    const enquiry = text.match(/^([\p{L}. ]{2,80})\s+(\+?[1-9][\dXx]{7,14})\s+(.{2,250}\b(?:pcs|pieces|chahiye)\b.*)$/iu);
    if (!enquiry) return null;
    return { action: "create_lead", details: { name: enquiry[1].trim(),
      phone: /x/i.test(enquiry[2]) ? "" : enquiry[2], requirement: enquiry[3] } };
  }
  const kind = command[1].toLowerCase();
  const fields = command[2].split("|").map(part => part.trim());
  if (kind === "lead" && fields.length <= 3 && fields[0]?.length >= 2 && fields[0].length <= 120 &&
      (!fields[1] || /^\+?[1-9]\d{7,14}$/.test(fields[1])) && (fields[2]?.length || 0) <= 500) {
    return { action: "create_lead", details: { name: fields[0], phone: fields[1] || "", requirement: fields[2] || "" } };
  }
  if (kind === "note" && fields.length === 2 && /^[\p{L}\p{N}. &'’-]{2,120}$/u.test(fields[0]) && /^[^\r\n]{2,500}$/.test(fields[1])) {
    return { action: "add_lead_note", details: { lead: fields[0], body: fields[1] } };
  }
  if (kind === "expense" && fields.length === 2 && /^\d{1,8}(?:\.\d{1,2})?$/.test(fields[0]) &&
      Number(fields[0]) > 0 && fields[1]?.length >= 2 && fields[1].length <= 120) {
    return { action: "create_global_expense", details: { amount: Number(fields[0]), vendor: fields[1] } };
  }
  return null;
}

const editFields = {
  task: { title: "Title" },
  create_lead: { name: "Name", phone: "Phone", requirement: "Requirement" },
  add_lead_note: { lead: "Lead", body: "Note" },
  create_global_expense: { amount: "Amount", vendor: "Vendor", date: "Date" },
};

export function applyWhatsAppDraftEdit(action, details, text) {
  const edit = /^badlo\s+([a-z]+)\s*:\s*(.{0,500})$/iu.exec(text);
  const field = edit?.[1].toLowerCase();
  if (!field || !Object.hasOwn(editFields[action] || {}, field)) return null;
  const value = edit[2].trim();
  if (field === "title" && (value.length < 2 || value.length > 120)) return null;
  if (field === "date" && (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    new Date(value + "T00:00:00Z").toJSON()?.slice(0, 10) !== value)) return null;
  if (field === "amount" && !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) return null;
  const current = Object.fromEntries(Object.keys(editFields[action]).filter(key => details[key] != null).map(key => [key, details[key]]));
  return { ...current, [field]: field === "amount" ? Number(value) : value };
}

export function whatsappEditPrompt(action) {
  const names = Object.keys(editFields[action] || {});
  return `Badlo ${names[0]}: new value likhkar bhejein. Fields: ${names.join(", ")}.`;
}

export function whatsappDraftPreview(action, fields, hinglish) {
  const labels = { ...editFields[action], ...(action === "create_global_expense" ? { currency: "Currency" } : {}) };
  const safe = value => String(value ?? "—").replace(/[\r\n]+/g, " ")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "[private]")
    .replace(/(?:\d[ -]?){12,19}/g, "[private]");
  const title = { task: "Personal task", create_lead: "CRM lead", add_lead_note: "CRM note", create_global_expense: "Expense" }[action];
  return [title, ...Object.entries(labels).map(([key, label]) => `${label}: ${safe(fields[key] || "—")}`),
    hinglish ? "Save karein?" : "Save this draft?"].join("\n");
}

export function parseWhatsAppApprovalDraft(text) {
  const commands = [
    ["payment", /^(?:(?:make|record|send)(?: a)? payment|payment|pay|payment karo)\b/i],
    ["delete", /^(?:delete|remove record)\b/i],
    ["bulk_send", /^(?:bulk send|send bulk|send campaign)\b/i],
    ["invoice_send", /^(?:send (?:an? )?invoice|invoice bhejo)\b/i],
    ["role_change", /^(?:change (?:a )?role|role change|change permissions?|role badlo)\b/i],
  ];
  const command = text.replace(/^nova\s+/i, "");
  for (const [action, expression] of commands) {
    const match = expression.exec(command);
    if (match) return { operation: action, reference: command.slice(match[0].length).replace(/^\s*[:–-]?\s*/, "").trim().slice(0, 240) };
  }
  return null;
}

// No account data and no writes. Only handle complete, unambiguous help requests.
export function whatsappQuickHelp(text) {
  const q = String(text).trim().toLowerCase().replace(/^nova\s+/, "").replace(/[!.?।]+$/, "").trim();
  if (/^(ok|okay|thanks|thank you)$/.test(q)) return "👍";
  if (/^(hi|hey|hello|help|what (can you|do you) do( on whatsapp)?)$/.test(q))
    return "Hi! I’m Nova. Try “my tasks”, “task: Call supplier” or “expense: 500 | Acme”. Review the draft before saving.";
  if (/^(namaste|नमस्ते|tum kya[ -]?kya kar sakte ho|tum क्या-क्या kar sakte ho|kya kar sakte ho)$/.test(q))
    return "Namaste! Apne tasks ke liye “mere tasks” likhein. Draft ke liye “task: Supplier ko call” ya “expense: 500 | Acme” bhejein. Save se pehle review karein.";
  if (/^(can you )?(create|add|record)( an?)? expense$|^expense$/.test(q))
    return "What amount and vendor should I use? Reply in this format for a draft: expense: 500 | Acme. Nothing saved yet.";
  if (/^(ek )?(expense|kharcha) (jod do|add karna hai|banao|add karo)$/.test(q))
    return "Kitna kharcha hua aur kis vendor ko diya? Draft ke liye aise bhejein: expense: 500 | Acme. Abhi save nahi hua.";
  return "";
}
