const MAX_MINOR = 9_000_000_000_000_000n;
const PRODUCT_TO_MINOR_DIVISOR = 100_000_000n;
const MONEY_SCALE = 1_000_000n;

function scaledDecimal(value, scaleDigits, code) {
  const raw = typeof value === "number" ? String(value) : String(value ?? "");
  if (!/^\d+(?:\.\d+)?$/.test(raw)) throw new Error(code);
  const [whole, fraction = ""] = raw.split(".");
  if (fraction.length > scaleDigits) throw new Error(code);
  return BigInt(whole) * (10n ** BigInt(scaleDigits))
    + BigInt(fraction.padEnd(scaleDigits, "0") || "0");
}

function roundHalfUp(numerator, denominator) {
  if (numerator < 0n || denominator <= 0n) throw new Error("invalid_invoice_math");
  return (numerator + denominator / 2n) / denominator;
}

function asSafeMinor(value, code) {
  if (value < 0n || value > MAX_MINOR) throw new Error(code);
  return Number(value);
}

function rupeesToMinor(value, code) {
  return roundHalfUp(scaledDecimal(value, 6, code), 10_000n);
}

function allocateMinor(totalMinor, weights) {
  if (totalMinor < 0n) throw new Error("invalid_invoice_allocation");
  if (totalMinor === 0n) return weights.map(() => 0n);
  const denominator = weights.reduce((sum, weight) => sum + weight, 0n);
  if (denominator <= 0n) throw new Error("invalid_invoice_allocation");
  const shares = weights.map((weight, index) => {
    const numerator = weight * totalMinor;
    return { index, amount: numerator / denominator, remainder: numerator % denominator };
  });
  const allocated = shares.reduce((sum, share) => sum + share.amount, 0n);
  const remaining = Number(totalMinor - allocated);
  const order = [...shares].sort((a, b) => {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  });
  for (let i = 0; i < remaining; i += 1) shares[order[i].index].amount += 1n;
  return shares.sort((a, b) => a.index - b.index).map((share) => share.amount);
}

/**
 * Reconcile invoice lines, invoice-level discount and GST entirely in integer paise.
 * Quantity supports four decimal places; unit prices and rupee amounts support six.
 */
export function calculateIndiaInvoiceLines({ items, invoiceSubtotal, discountType, discount, invoiceTaxRate }) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 500) {
    throw new Error("invalid_invoice_items");
  }

  const subtotalMinor = rupeesToMinor(invoiceSubtotal, "invalid_invoice_subtotal");
  const rawDiscount = scaledDecimal(discount ?? "0", 6, "invalid_invoice_discount");
  let discountMinor;
  if (discountType === "percent") {
    if (rawDiscount > 100n * MONEY_SCALE) throw new Error("invalid_invoice_discount");
    // A percent with six decimal places is scaled by 1e6; 100% = 100e6.
    discountMinor = roundHalfUp(subtotalMinor * rawDiscount, 100n * MONEY_SCALE);
  } else if (discountType === "flat") {
    discountMinor = roundHalfUp(rawDiscount, 10_000n);
  } else {
    throw new Error("invalid_invoice_discount");
  }
  if (discountMinor > subtotalMinor) throw new Error("invoice_discount_exceeds_subtotal");

  const lines = items.map((item) => {
    const quantityUnits = scaledDecimal(item?.quantity, 4, "invalid_invoice_quantity");
    const priceUnits = scaledDecimal(item?.rate, 6, "invalid_invoice_unit_price");
    if (quantityUnits <= 0n) throw new Error("invalid_invoice_quantity");
    const lineSubtotalNumerator = quantityUnits * priceUnits;
    const rateValue = item?.gst_rate === null || item?.gst_rate === undefined || item?.gst_rate === ""
      ? invoiceTaxRate
      : item.gst_rate;
    const rateBps = roundHalfUp(scaledDecimal(rateValue ?? "0", 6, "invalid_invoice_tax_rate"), 10_000n);
    if (rateBps > 10000n) throw new Error("invalid_invoice_tax_rate");
    return { description: item.description, hsn_sac_code: item.hsn_sac_code,
      unit_code: item.unit_code, quantity: item.quantity, unit_price: item.rate,
      lineSubtotalNumerator, rateBps };
  });

  const computedSubtotalNumerator = lines.reduce((sum, line) => sum + line.lineSubtotalNumerator, 0n);
  const computedSubtotal = roundHalfUp(computedSubtotalNumerator, PRODUCT_TO_MINOR_DIVISOR);
  if (computedSubtotal > MAX_MINOR) throw new Error("invoice_subtotal_exceeds_limit");
  if (computedSubtotalNumerator === 0n && subtotalMinor > 0n) throw new Error("invoice_lines_do_not_reconcile");
  if (computedSubtotal - subtotalMinor > 1n || subtotalMinor - computedSubtotal > 1n) {
    throw new Error("invoice_lines_do_not_reconcile");
  }

  const subtotalShares = allocateMinor(subtotalMinor, lines.map((line) => line.lineSubtotalNumerator));
  const subtotalAllocatedLines = lines.map((line, index) => ({
    ...line, lineSubtotalMinor: subtotalShares[index],
  }));
  const discountShares = allocateMinor(discountMinor, subtotalAllocatedLines.map((line) => line.lineSubtotalMinor));
  const allocatedLines = subtotalAllocatedLines.map((line, index) => {
    const lineDiscount = discountShares[index];
    const taxable = line.lineSubtotalMinor > lineDiscount ? line.lineSubtotalMinor - lineDiscount : 0n;
    const tax = roundHalfUp(taxable * line.rateBps, 10000n);
    return {
      description: line.description,
      hsn_sac_code: line.hsn_sac_code,
      unit_code: line.unit_code,
      quantity: line.quantity,
      unit_price: line.unit_price,
      discount_amount: asSafeMinor(lineDiscount, "invoice_discount_exceeds_limit") / 100,
      taxable_value: asSafeMinor(taxable, "invoice_taxable_value_exceeds_limit") / 100,
      tax_rate: Number(line.rateBps) / 100,
      tax_amount: asSafeMinor(tax, "invoice_line_tax_exceeds_limit") / 100,
      lineSubtotalMinor: line.lineSubtotalMinor,
      lineDiscountMinor: lineDiscount,
      taxableMinor: taxable,
      taxMinor: tax,
    };
  });

  const taxableMinor = subtotalMinor - discountMinor;
  const lineTaxableMinor = allocatedLines.reduce((sum, line) => sum + line.taxableMinor, 0n);
  const lineTaxMinor = allocatedLines.reduce((sum, line) => sum + line.taxMinor, 0n);
  return {
    subtotalMinor: asSafeMinor(subtotalMinor, "invoice_subtotal_exceeds_limit"),
    discountMinor: asSafeMinor(discountMinor, "invoice_discount_exceeds_limit"),
    taxableMinor: asSafeMinor(taxableMinor, "invoice_taxable_value_exceeds_limit"),
    computedLineSubtotalMinor: asSafeMinor(computedSubtotal, "invoice_subtotal_exceeds_limit"),
    lineTaxableMinor: asSafeMinor(lineTaxableMinor, "invoice_taxable_value_exceeds_limit"),
    lineTaxMinor: asSafeMinor(lineTaxMinor, "invoice_line_tax_exceeds_limit"),
    lines: allocatedLines.map(({ lineSubtotalMinor, lineDiscountMinor, taxableMinor: taxable, taxMinor, ...line }) => line),
  };
}
