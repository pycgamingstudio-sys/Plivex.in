/**
 * Exact integer-minor-unit arithmetic shared by the Main Workspace invoice
 * and quotation tax handlers. Quantities are accepted to four decimal places;
 * tax rates support one decimal basis point for rates such as Quebec QST.
 */
const MAX_MINOR = BigInt(Number.MAX_SAFE_INTEGER);
const QUANTITY_SCALE = 10000n;
const RATE_SCALE = 100000n;

/** @returns {{ ok: false, code: string, message: string }} */
const fail = (code, message) => ({ ok: false, code, message });
const roundHalfUp = (numerator, denominator) => (numerator + denominator / 2n) / denominator;
const safeNumber = (value) => value >= 0n && value <= MAX_MINOR ? Number(value) : null;

/** @returns {{ ok: false, code: string, message: string } | { ok: true, subtotalMinor: number, discountMinor: number, taxableMinor: number }} */
export function calculateInvoiceLineTotalsMinor(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
    return fail("INVALID_ITEMS", "Add between 1 and 100 invoice lines.");
  }

  let subtotalMinor = 0n;
  let discountMinor = 0n;
  for (const item of items) {
    const quantity = Number(item?.quantity);
    const unitPriceMinor = item?.unit_price_minor;
    const lineDiscountMinor = item?.discount_minor ?? 0;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000
      || !Number.isSafeInteger(Math.round(quantity * 10000))
      || Math.abs(quantity * 10000 - Math.round(quantity * 10000)) > 1e-7
      || typeof unitPriceMinor !== "number" || !Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0
      || typeof lineDiscountMinor !== "number" || !Number.isSafeInteger(lineDiscountMinor) || lineDiscountMinor < 0) {
      return fail("INVALID_ITEM_VALUES", "Invoice line quantity, price or discount is invalid.");
    }

    const quantityScaled = BigInt(Math.round(quantity * 10000));
    const lineGrossMinor = roundHalfUp(BigInt(unitPriceMinor) * quantityScaled, QUANTITY_SCALE);
    if (lineGrossMinor > MAX_MINOR) {
      return fail("AMOUNT_OUT_OF_RANGE", "Invoice line amount exceeds supported limits.");
    }
    const lineDiscount = BigInt(lineDiscountMinor);
    if (lineDiscount > lineGrossMinor) {
      return fail("INVALID_ITEM_DISCOUNT", "A line discount cannot exceed its line amount.");
    }
    subtotalMinor += lineGrossMinor;
    discountMinor += lineDiscount;
    if (subtotalMinor > MAX_MINOR || discountMinor > MAX_MINOR) {
      return fail("AMOUNT_OUT_OF_RANGE", "Invoice subtotal or discount exceeds supported limits.");
    }
  }

  const taxableMinor = subtotalMinor - discountMinor;
  return {
    ok: true,
    subtotalMinor: Number(subtotalMinor),
    discountMinor: Number(discountMinor),
    taxableMinor: Number(taxableMinor),
  };
}

/** @returns {{ ok: false, code: string, message: string } | { ok: true, taxableMinor: number, taxMinor: number, totalMinor: number, totalRateBps: number }} */
export function calculateInvoiceTaxMinor({ taxableMinor, components, priceMode = "exclusive" }) {
  if (!Number.isSafeInteger(taxableMinor) || taxableMinor < 0
    || !Array.isArray(components) || components.length < 1 || components.length > 8
    || !["inclusive", "exclusive"].includes(priceMode)) {
    return fail("INVALID_TAX_INPUT", "Taxable amount, components or price mode is invalid.");
  }

  const ids = new Set();
  let totalRateScaled = 0n;
  const normalized = [];
  for (const component of components) {
    const id = String(component?.id || "").trim();
    const rateBps = Number(component?.rateBps);
    const scaledRate = Math.round(rateBps * 10);
    if (!id || ids.has(id) || !Number.isFinite(rateBps) || rateBps < 0 || rateBps > 10000
      || Math.abs(rateBps * 10 - scaledRate) > 1e-7) {
      return fail("INVALID_TAX_COMPONENT", "Tax components must have unique IDs and valid rates.");
    }
    ids.add(id);
    totalRateScaled += BigInt(scaledRate);
    normalized.push(BigInt(scaledRate));
  }
  if (totalRateScaled > RATE_SCALE) {
    return fail("COMBINED_RATE_OUT_OF_RANGE", "Combined tax rate exceeds 100%.");
  }

  const grossMinor = BigInt(taxableMinor);
  let netMinor = grossMinor;
  let taxMinor = 0n;
  if (priceMode === "inclusive") {
    netMinor = roundHalfUp(grossMinor * RATE_SCALE, RATE_SCALE + totalRateScaled);
    taxMinor = grossMinor - netMinor;
  } else {
    for (const rateScaled of normalized) {
      taxMinor += roundHalfUp(grossMinor * rateScaled, RATE_SCALE);
    }
  }

  const totalMinor = netMinor + taxMinor;
  const net = safeNumber(netMinor);
  const tax = safeNumber(taxMinor);
  const total = safeNumber(totalMinor);
  if (net === null || tax === null || total === null) {
    return fail("AMOUNT_OUT_OF_RANGE", "Invoice tax total exceeds supported limits.");
  }
  return {
    ok: true,
    taxableMinor: net,
    taxMinor: tax,
    totalMinor: total,
    totalRateBps: Number(totalRateScaled) / 10,
  };
}

const QUOTATION_MAX_MINOR = 9_000_000_000_000_000n;

const safeMinor = (value) => Number.isSafeInteger(value) && value >= 0 && value <= Number(QUOTATION_MAX_MINOR);

/**
 * Calculate quotation totals without IEEE-754 multiplication on currency values.
 * Quantity is accepted to four decimal places; unit prices and money totals are minor units.
 */
export function calculateQuotationMoney({ items, discountMinor, shippingMinor, shippingTaxable = false, components }) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100
    || !safeMinor(discountMinor) || !safeMinor(shippingMinor)
    || typeof shippingTaxable !== "boolean" || !Array.isArray(components)) {
    throw new Error("invalid_quotation_money_inputs");
  }

  let subtotal = 0n;
  for (const item of items) {
    const quantity = Number(item?.quantity);
    const unitPrice = item?.unit_price_minor;
    const quantityUnits = Math.round(quantity * 10_000);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000
      || !Number.isSafeInteger(quantityUnits) || Math.abs(quantityUnits - quantity * 10_000) > 1e-7
      || !safeMinor(unitPrice)) {
      throw new Error("invalid_quotation_line");
    }
    const lineMinor = (BigInt(quantityUnits) * BigInt(unitPrice) + 5_000n) / 10_000n;
    if (lineMinor > QUOTATION_MAX_MINOR - subtotal) throw new Error("quotation_subtotal_exceeds_limit");
    subtotal += lineMinor;
  }

  const discount = BigInt(discountMinor);
  const shipping = BigInt(shippingMinor);
  if (discount > subtotal) throw new Error("quotation_discount_exceeds_subtotal");
  const itemTaxable = subtotal - discount;
  const taxable = itemTaxable + (shippingTaxable ? shipping : 0n);
  if (taxable > QUOTATION_MAX_MINOR) throw new Error("quotation_taxable_exceeds_limit");

  const calculatedTax = components.length ? calculateInvoiceTaxMinor({
    taxableMinor: Number(taxable),
    components: components.map((component, index) => ({ id: String(index), rateBps: component.rateBps })),
  }) : { ok: true, taxMinor: 0, totalRateBps: 0 };
  if (!calculatedTax.ok) {
    throw new Error(calculatedTax.code === "AMOUNT_OUT_OF_RANGE"
      ? "quotation_tax_exceeds_limit" : "invalid_tax_component_rate");
  }
  const tax = BigInt(calculatedTax.taxMinor);
  if (tax > QUOTATION_MAX_MINOR) throw new Error("quotation_tax_exceeds_limit");

  const total = itemTaxable + shipping + tax;
  if (total > QUOTATION_MAX_MINOR) throw new Error("quotation_total_exceeds_limit");

  return {
    subtotalMinor: Number(subtotal),
    taxableMinor: Number(taxable),
    taxMinor: Number(tax),
    shippingMinor: Number(shipping),
    totalMinor: Number(total),
    totalRateBps: calculatedTax.totalRateBps,
  };
}
