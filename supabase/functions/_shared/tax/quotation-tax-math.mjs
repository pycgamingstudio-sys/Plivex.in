const MAX_MINOR = 9_000_000_000_000_000n;
const MAX_SAFE_RATE = BigInt(Number.MAX_SAFE_INTEGER);

const safeMinor = (value) => Number.isSafeInteger(value) && value >= 0 && value <= Number(MAX_MINOR);

/**
 * Calculate quotation totals without IEEE-754 multiplication on currency values.
 * Quantity is accepted to four decimal places; unit prices and money totals are minor units.
 */
export function calculateQuotationMoney({ items, discountMinor, shippingMinor, components }) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100
    || !safeMinor(discountMinor) || !safeMinor(shippingMinor)
    || !Array.isArray(components)) {
    throw new Error("invalid_quotation_money_inputs");
  }

  let subtotal = 0n;
  for (const item of items) {
    const quantity = Number(item?.quantity);
    const unitPrice = item?.unit_price_minor;
    const quantityUnits = Math.round(quantity * 10_000);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000
      || !Number.isSafeInteger(quantityUnits) || quantityUnits !== quantity * 10_000
      || !safeMinor(unitPrice)) {
      throw new Error("invalid_quotation_line");
    }
    const lineMinor = (BigInt(quantityUnits) * BigInt(unitPrice) + 5_000n) / 10_000n;
    if (lineMinor > MAX_MINOR - subtotal) throw new Error("quotation_subtotal_exceeds_limit");
    subtotal += lineMinor;
  }

  const discount = BigInt(discountMinor);
  const shipping = BigInt(shippingMinor);
  if (discount > subtotal) throw new Error("quotation_discount_exceeds_subtotal");
  const taxable = subtotal - discount;

  let tax = 0n;
  let totalRate = 0n;
  for (const component of components) {
    const rate = Number(component?.rateBps);
    if (!Number.isSafeInteger(rate) || rate < 0) throw new Error("invalid_tax_component_rate");
    const rateBig = BigInt(rate);
    totalRate += rateBig;
    tax += (taxable * rateBig + 5_000n) / 10_000n;
    if (tax > MAX_MINOR || totalRate > MAX_SAFE_RATE) throw new Error("quotation_tax_exceeds_limit");
  }

  const total = taxable + tax + shipping;
  if (total > MAX_MINOR) throw new Error("quotation_total_exceeds_limit");

  return {
    subtotalMinor: Number(subtotal),
    taxableMinor: Number(taxable),
    taxMinor: Number(tax),
    shippingMinor: Number(shipping),
    totalMinor: Number(total),
    totalRateBps: Number(totalRate),
  };
}
