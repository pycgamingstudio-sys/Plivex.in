const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CURRENCIES = new Set(["INR","USD","GBP","AED","CAD","AUD","SGD"]);
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10) === value;
}

/** @param {any} action */
export function validateGlobalPurchaseOrderAction(action) {
  if (!action || action.type !== "create_global_purchase_order") return null;
  const payload = action.payload && typeof action.payload === "object" && !Array.isArray(action.payload) ? action.payload : {};
  const supplierId = String(payload.supplier_id || "");
  const currency = String(payload.currency_code || "").trim().toUpperCase();
  const expectedDate = payload.expected_date === null || payload.expected_date === undefined || payload.expected_date === "" ? null : String(payload.expected_date);
  const supplierReference = typeof payload.supplier_reference === "string" ? payload.supplier_reference.trim() : "";
  const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";
  if (!UUID.test(supplierId) || !CURRENCIES.has(currency)
    || (expectedDate !== null && (!validDate(expectedDate) || expectedDate < new Date().toISOString().slice(0,10)))
    || supplierReference.length > 160 || notes.length > 4000
    || !Array.isArray(payload.items) || payload.items.length < 1 || payload.items.length > 100) return null;
  const items = [];
  const seen = new Set();
  for (const item of payload.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const productId = String(item.product_id || "");
    const quantity = item.quantity;
    const unitCost = item.unit_cost;
    if (!UUID.test(productId) || seen.has(productId)
      || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
      || quantity > 1_000_000 || Math.round(quantity * 10000) !== quantity * 10000
      || typeof unitCost !== "number" || !Number.isFinite(unitCost) || unitCost < 0 || unitCost > 9_000_000_000_000
      || Math.round(unitCost * 100) !== unitCost * 100) return null;
    seen.add(productId);
    items.push({ product_id: productId, quantity, unit_cost_minor: Math.round(unitCost * 100) });
  }
  return {
    type: "create_global_purchase_order",
    payload: { supplier_id: supplierId, currency_code: currency, expected_date: expectedDate, supplier_reference: supplierReference || null, notes: notes || null, items },
  };
}

/** @param {any} action @param {{global_workspace?:boolean,suppliers?:Array<Record<string,unknown>>,products?:Array<Record<string,unknown>>,currency_code?:string}} context */
export function validateGlobalPurchaseOrderAgainstContext(action, context = {}) {
  const validated = validateGlobalPurchaseOrderAction(action);
  if (!validated) return { ok: false, reason: "invalid_action" };
  if (!context || context.global_workspace !== true || !Array.isArray(context.suppliers)) return { ok: false, reason: "supplier_context_unavailable" };
  const supplier = context.suppliers.find((item) => item?.id === validated.payload.supplier_id);
  if (!supplier) return { ok: false, reason: "supplier_not_found" };
  if (!Array.isArray(context.products)) return { ok: false, reason: "product_context_unavailable" };
  const currency = String(context.currency_code || "").trim().toUpperCase();
  if (!currency || currency !== validated.payload.currency_code) return { ok: false, reason: "workspace_currency_mismatch" };
  for (const item of validated.payload.items) {
    const product = context.products.find((entry) => entry?.id === item.product_id && entry?.is_active !== false);
    if (!product) return { ok: false, reason: "product_not_found" };
    if (String(product.currency_code || "").toUpperCase() !== currency) return { ok: false, reason: "product_currency_mismatch" };
  }
  return {
    ok: true,
    summary: "Create a draft Main Workspace purchase order for " + String(supplier.name || "the selected supplier")
      + " with " + validated.payload.items.length + " catalog line(s) in " + currency
      + ". This saves a draft only; it does not send the order or change stock.",
  };
}
