const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLIENT_FIELDS = new Set(["name","email","phone","tax_registration_number","billing_address","shipping_address","notes","status"]);
const PRODUCT_FIELDS = new Set(["name","sku","description","unit","sale_price","purchase_cost","currency_code","tax_code","is_active"]);

function normalizePatch(type, raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const allowed = type === "update_global_client" ? CLIENT_FIELDS : PRODUCT_FIELDS;
  const keys = Object.keys(raw);
  if (!keys.length || keys.some((key) => !allowed.has(key))) return null;
  const values = {};
  for (const [key,value] of Object.entries(raw)) {
    if (["billing_address","shipping_address"].includes(key)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      values[key] = value;
    } else if (["name","email","phone","tax_registration_number","notes","sku","description","unit","currency_code","tax_code"].includes(key)) {
      if (value !== null && typeof value !== "string") return null;
      const limits = { name: 200, email: 254, phone: 40, tax_registration_number: 80, notes: 4000, sku: 80, description: 4000, unit: 32, currency_code: 3, tax_code: 64 };
      const limit = limits[key] || 200;
      const clean = value === null ? null : value.trim();
      if (clean !== null && (!clean || clean.length > limit)) return null;
      if (key === "email" && clean && !EMAIL.test(clean)) return null;
      values[key] = clean;
    } else if (key === "sale_price" || key === "purchase_cost") {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 9_000_000_000_000) return null;
      values[key] = value;
    } else if (key === "status") {
      if (!["active","archived"].includes(String(value))) return null;
      values[key] = value;
    } else if (key === "is_active") {
      if (typeof value !== "boolean") return null;
      values[key] = value;
    }
  }
  if (values.name !== undefined && (typeof values.name !== "string" || !values.name.trim())) return null;
  if (values.currency_code !== undefined && (typeof values.currency_code !== "string" || !/^[A-Z]{3}$/.test(values.currency_code))) return null;
  if ((values.sale_price !== undefined || values.purchase_cost !== undefined) && !values.currency_code) return null;
  return values;
}

/** @param {any} action */
export function validateGlobalRecordUpdateAction(action) {
  if (!action || !["update_global_client","update_global_product"].includes(action.type)) return null;
  const payload = action.payload && typeof action.payload === "object" && !Array.isArray(action.payload) ? action.payload : {};
  const idKey = action.type === "update_global_client" ? "client_id" : "product_id";
  const id = String(payload[idKey] || "");
  if (!UUID.test(id)) return null;
  const values = normalizePatch(action.type, payload.values);
  if (!values) return null;
  return { type: action.type, payload: { [idKey]: id, values } };
}

/** @param {any} action @param {{ clients?: Array<Record<string, unknown>>, products?: Array<Record<string, unknown>>, currency_code?: string }} context */
export function validateGlobalRecordUpdateAgainstContext(action, context = {}) {
  const validated = validateGlobalRecordUpdateAction(action);
  if (!validated) return { ok: false, reason: "invalid_action" };
  if (!context || typeof context !== "object") return { ok: false, reason: "client_context_unavailable" };
  const isClient = validated.type === "update_global_client";
  const id = isClient ? validated.payload.client_id : validated.payload.product_id;
  const records = isClient ? context.clients : context.products;
  if (!Array.isArray(records)) return { ok: false, reason: isClient ? "client_context_unavailable" : "product_context_unavailable" };
  const record = records.find((item) => item?.id === id);
  if (!record) return { ok: false, reason: isClient ? "client_not_found" : "product_not_found" };
  if (!isClient && validated.payload.values.currency_code
    && String(validated.payload.values.currency_code).toUpperCase() !== String(context.currency_code || "").toUpperCase()) {
    return { ok: false, reason: "workspace_currency_mismatch" };
  }
  return {
    ok: true,
    summary: isClient
      ? "Update the selected Main Workspace client " + String(record.name || "") + " with the explicitly supplied fields. The saved record will be re-read before confirmation is reported."
      : "Update the selected Main Workspace product " + String(record.name || "") + " with the explicitly supplied fields. The saved catalog record will be re-read before confirmation is reported.",
  };
}
