const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateGlobalStockAdjustmentAction(action) {
  if (!action || action.type !== "adjust_global_stock") return null;
  const payload = action.payload && typeof action.payload === "object" ? action.payload : {};
  const productId = String(payload.product_id || "");
  const quantityDelta = payload.quantity_delta;
  const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";
  if (!UUID.test(productId)) return null;
  if (typeof quantityDelta !== "number" || !Number.isFinite(quantityDelta)
    || quantityDelta === 0 || Math.abs(quantityDelta) > 1_000_000_000_000
    || Math.round(quantityDelta * 10000) !== quantityDelta * 10000) return null;
  if (!notes || notes.length > 1000) return null;
  return {
    type: "adjust_global_stock",
    payload: { product_id: productId, quantity_delta: quantityDelta, notes },
  };
}

export function validateGlobalStockAdjustmentAgainstContext(action, context) {
  const validated = validateGlobalStockAdjustmentAction(action);
  if (!validated) return { ok: false, reason: "invalid_action" };
  if (!context || !Array.isArray(context.products) || !Array.isArray(context.stock_levels)) {
    return { ok: false, reason: "stock_context_unavailable" };
  }
  const product = context.products.find((item) => item?.id === validated.payload.product_id && item?.is_active !== false);
  if (!product) return { ok: false, reason: "product_not_found" };
  const stock = context.stock_levels.find((item) => item?.product_id === validated.payload.product_id);
  if (!stock) return { ok: false, reason: "stock_context_unavailable" };
  const currentQuantity = Number(stock.quantity);
  if (!Number.isFinite(currentQuantity) || currentQuantity < 0) {
    return { ok: false, reason: "stock_context_unavailable" };
  }
  const resultingQuantity = currentQuantity + validated.payload.quantity_delta;
  if (resultingQuantity < 0) {
    return { ok: false, reason: "insufficient_stock", available: currentQuantity, product_name: product.name || product.title || null };
  }
  return {
    ok: true,
    current_quantity: currentQuantity,
    resulting_quantity: resultingQuantity,
    product_name: product.name || product.title || null,
    summary: "Adjust Main Workspace stock for " + (product.name || product.title || "the selected product")
      + " by " + (validated.payload.quantity_delta > 0 ? "+" : "") + validated.payload.quantity_delta
      + ". Recorded stock will move from " + currentQuantity + " to " + resultingQuantity
      + "; reason: " + validated.payload.notes + ".",
  };
}
