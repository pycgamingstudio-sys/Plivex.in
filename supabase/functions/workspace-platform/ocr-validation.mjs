const ALLOWED_TYPES = new Set(["invoice", "receipt", "purchase_order", "identity", "other"]);
const cleanText = (value, max = 240) => typeof value === "string" ? value.trim().slice(0, max) || null : null;
const cleanDocumentText = (value) => typeof value === "string"
  ? value.replace(/\\r\\n?/g, "\\n")
    .replace(/[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]/g, " ")
    .replace(/[ \\t]+\\n/g, "\\n")
    .trim()
    .slice(0, 12000) || null
  : null;
const validDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const finiteAmount = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
};
export function validateOcrExtraction(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("OCR_INVALID_RESPONSE");
  const notes = Array.isArray(input.review_notes)
    ? input.review_notes.filter((item) => typeof item === "string").map((item) => item.trim().slice(0, 240)).filter(Boolean).slice(0, 20)
    : typeof input.review_notes === "string" && input.review_notes.trim() ? [input.review_notes.trim().slice(0, 240)] : [];
  const note = (message) => { if (!notes.includes(message)) notes.push(message); };
  const type = ALLOWED_TYPES.has(input.document_type) ? input.document_type : "other";
  if (type !== input.document_type) note("Document type needs human confirmation.");
  const dateValue = (key) => {
    if (input[key] === null || input[key] === undefined || input[key] === "") return null;
    if (validDate(input[key])) return input[key];
    note(key === "document_date" ? "Document date is missing or invalid." : "Due date is missing or invalid.");
    return null;
  };
  const amountValue = (key) => {
    if (input[key] === null || input[key] === undefined || input[key] === "") return null;
    const value = finiteAmount(input[key]);
    if (value === null) note(key.replaceAll("_", " ") + " needs review.");
    return value;
  };
  const currency = typeof input.currency === "string" && /^[A-Za-z]{3}$/.test(input.currency.trim())
    ? input.currency.trim().toUpperCase() : null;
  if (input.currency && !currency) note("Currency code is invalid or unclear.");
  if (Array.isArray(input.line_items) && input.line_items.length > 200) throw new Error("OCR_INVALID_RESPONSE");
  const lineItems = Array.isArray(input.line_items) ? input.line_items.slice(0, 200).map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      note("One or more line items need review.");
      return { description: null, quantity: null, unit_price: null, tax_rate: null, line_total: null };
    }
    const read = (key, options) => {
      if (item[key] === null || item[key] === undefined || item[key] === "") return null;
      const value = finiteAmount(item[key], options);
      if (value === null) note("Line item " + (index + 1) + " " + key.replaceAll("_", " ") + " needs review.");
      return value;
    };
    return {
      description: cleanText(item.description, 300),
      quantity: read("quantity", { min: Number.MIN_VALUE }),
      unit_price: read("unit_price"),
      tax_rate: read("tax_rate", { max: 100 }),
      line_total: read("line_total"),
    };
  }) : [];
  if (input.line_items !== null && input.line_items !== undefined && !Array.isArray(input.line_items)) note("Line items format needs review.");
  const subtotal = amountValue("subtotal");
  const taxTotal = amountValue("tax_total");
  const total = amountValue("total");
  if (subtotal !== null && taxTotal !== null && total !== null && Math.abs(subtotal + taxTotal - total) > 0.02) note("Subtotal plus tax does not match the extracted total.");
  const lineSum = lineItems.every((item) => item.line_total !== null) && lineItems.length
    ? lineItems.reduce((sum, item) => sum + item.line_total, 0) : null;
  if (subtotal !== null && lineSum !== null && Math.abs(lineSum - subtotal) > 0.02) note("Line item totals do not match the extracted subtotal.");
  const confidence = finiteAmount(input.confidence, { min: 0, max: 1 });
  if (input.confidence !== null && input.confidence !== undefined && confidence === null) note("OCR confidence score is invalid.");
  return {
    document_type: type, supplier_name: cleanText(input.supplier_name, 200),
    supplier_tax_id: cleanText(input.supplier_tax_id, 80), document_number: cleanText(input.document_number, 100),
    document_date: dateValue("document_date"), due_date: dateValue("due_date"), currency,
    subtotal, tax_total: taxTotal, total, line_items: lineItems,
    payment_reference: cleanText(input.payment_reference, 160), confidence,
    document_text: cleanDocumentText(input.document_text), review_notes: notes.slice(0, 30),
  };
}
