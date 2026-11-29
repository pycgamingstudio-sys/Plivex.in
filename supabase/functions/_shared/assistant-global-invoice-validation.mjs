const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCIES = new Set(["INR","USD","GBP","AED","CAD","AUD","SGD"]);

function validDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10) === value;
}

function normalizeTaxContext(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const allowed = ["tax_mode","tax_treatment","price_mode","registration_confirmed","place_of_supply_confirmed","tax_category_confirmed","tax_category","place_of_supply","collection_obligation_attested","destination_jurisdiction","india_supply_type","no_tax_confirmed","tax_code"];
  const output = {};
  for (const key of allowed) if (Object.prototype.hasOwnProperty.call(value,key)) output[key] = value[key];
  if (!["standard","no_tax"].includes(String(output.tax_mode || ""))) return undefined;
  if (output.tax_mode === "no_tax") {
    if (output.no_tax_confirmed !== true) return undefined;
  } else {
    if (output.registration_confirmed !== true || output.place_of_supply_confirmed !== true
      || output.tax_category_confirmed !== true || typeof output.tax_category !== "string" || !output.tax_category.trim()
      || typeof output.place_of_supply !== "string" || !output.place_of_supply.trim()
      || !["exclusive","inclusive"].includes(String(output.price_mode || ""))) return undefined;
    if (output.destination_jurisdiction !== undefined && (!output.destination_jurisdiction || typeof output.destination_jurisdiction !== "object" || Array.isArray(output.destination_jurisdiction))) return undefined;
  }
  return output;
}

/** @param {any} action */
export function validateGlobalInvoiceDraftAction(action) {
  if (!action || action.type !== "create_global_invoice") return null;
  const payload = action.payload && typeof action.payload === "object" && !Array.isArray(action.payload) ? action.payload : {};
  const clientId = String(payload.client_id || "");
  const currency = String(payload.currency_code || "").trim().toUpperCase();
  const issueDate = String(payload.issue_date || "");
  const dueDate = payload.due_date === null || payload.due_date === undefined || payload.due_date === "" ? null : String(payload.due_date);
  const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";
  if (!UUID.test(clientId) || !CURRENCIES.has(currency) || !validDate(issueDate)
    || (dueDate !== null && (!validDate(dueDate) || dueDate < issueDate))
    || notes.length > 4000 || !Array.isArray(payload.items) || payload.items.length < 1 || payload.items.length > 100) return null;
  const items = [];
  for (const item of payload.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const description = typeof item.description === "string" ? item.description.trim() : "";
    const quantity = item.quantity;
    const unitPrice = item.unit_price;
    const discount = item.discount === undefined || item.discount === null ? 0 : item.discount;
    const productId = item.product_id === undefined || item.product_id === null || item.product_id === "" ? null : String(item.product_id);
    if (!description || description.length > 500 || typeof quantity !== "number" || !Number.isFinite(quantity)
      || quantity <= 0 || quantity > 1_000_000 || Math.round(quantity * 10000) !== quantity * 10000
      || typeof unitPrice !== "number" || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 9_000_000_000_000
      || typeof discount !== "number" || !Number.isFinite(discount) || discount < 0 || discount > quantity * unitPrice
      || (productId !== null && !UUID.test(productId))) return null;
    items.push({ description, quantity, unit_price: unitPrice, discount, product_id: productId });
  }
  const taxContext = normalizeTaxContext(payload.tax_context);
  if (taxContext === undefined) return null;
  return {
    type: "create_global_invoice",
    payload: { client_id: clientId, currency_code: currency, issue_date: issueDate, due_date: dueDate, notes, items, tax_context: taxContext },
  };
}

/** @param {any} action @param {{ global_workspace?: boolean, clients?: Array<Record<string, unknown>>, currency_code?: string, country_code?: string, products?: Array<Record<string, unknown>> }} context */
export function validateGlobalInvoiceDraftAgainstContext(action, context = {}) {
  const validated = validateGlobalInvoiceDraftAction(action);
  if (!validated) return { ok: false, reason: "invalid_action" };
  if (!context || context.global_workspace !== true || !Array.isArray(context.clients)) return { ok: false, reason: "client_context_unavailable" };
  const client = context.clients.find((item) => item?.id === validated.payload.client_id && item?.is_active !== false);
  if (!client) return { ok: false, reason: "client_not_found" };
  const currency = String(context.currency_code || "").trim().toUpperCase();
  if (!currency || currency !== validated.payload.currency_code) return { ok: false, reason: "workspace_currency_mismatch" };
  if (validated.payload.items.some((item) => item.product_id)
    && (!Array.isArray(context.products) || validated.payload.items.some((item) => item.product_id && !context.products.some((product) => product?.id === item.product_id && product?.is_active !== false)))) {
    return { ok: false, reason: "product_context_unavailable" };
  }
  const country = String(context.country_code || "").trim().toUpperCase();
  const tax = validated.payload.tax_context;
  if (tax && tax.tax_mode !== "no_tax") {
    if (country === "IN" && !["INTRA", "INTER"].includes(String(tax.india_supply_type || "").toUpperCase())) return { ok: false, reason: "tax_evidence_incomplete" };
    if (country === "US" && (!String(tax.destination_jurisdiction?.state || "").trim() || tax.collection_obligation_attested !== true)) return { ok: false, reason: "tax_evidence_incomplete" };
    if (country === "CA" && (!String(tax.destination_jurisdiction?.province || "").trim() || tax.collection_obligation_attested !== true)) return { ok: false, reason: "tax_evidence_incomplete" };
  }
  return {
    ok: true,
    client_name: String(client.name || client.company || "selected client"),
    summary: "Prepare a draft Main Workspace invoice for " + String(client.name || client.company || "the selected client")
      + " in " + validated.payload.currency_code + " with " + validated.payload.items.length
      + " line(s). It will remain a draft and will not be issued or sent.",
  };
}
