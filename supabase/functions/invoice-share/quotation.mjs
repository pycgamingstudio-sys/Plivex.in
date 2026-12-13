const clean = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + "T00:00:00Z").toJSON()?.slice(0, 10) === value;
const number = (value) => (typeof value === "number" || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))) && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1e11;

export function sanitizeQuotationShare(value) {
  if (!value || !clean(value.number, 80) || !date(value.date) || (value.validUntil && (!date(value.validUntil) || value.validUntil < value.date)) ||
      !/^(INR|USD|GBP|AED|CAD|AUD|SGD)$/.test(value.currency || "") || !number(value.total) ||
      !Array.isArray(value.items) || value.items.length < 1 || value.items.length > 100) return null;
  if (value.items.some(item => !item || !clean(item.description, 240) || !number(item.quantity) || Number(item.quantity) <= 0 || !number(item.rate))) return null;
  return {
    number: clean(value.number, 80), date: value.date, validUntil: value.validUntil || null, currency: value.currency,
    businessName: clean(value.businessName, 120), clientName: clean(value.clientName, 120), total: Number(value.total),
    subtotal: number(value.subtotal) ? Number(value.subtotal) : null,
    discount: number(value.discount) ? Number(value.discount) : null,
    tax: number(value.tax) ? Number(value.tax) : null,
    shipping: number(value.shipping) ? Number(value.shipping) : null,
    notes: clean(value.notes, 2000), terms: clean(value.terms, 2000),
    items: value.items.map(item => ({ description: clean(item.description, 240), quantity: Number(item.quantity), rate: Number(item.rate) })),
  };
}
