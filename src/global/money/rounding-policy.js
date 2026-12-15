/**
 * Exact minor-unit arithmetic. Tax is rounded half-up per invoice line.
 * Invoice-level reconciliation is a separate, explicitly posted round-off.
 */
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const MIN = BigInt(Number.MIN_SAFE_INTEGER);

function toSafeNumber(value, label) {
  if (value > MAX || value < MIN) throw new RangeError(`${label} exceeds the safe integer range.`);
  return Number(value);
}

export function divideRoundHalfUp(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new TypeError("Expected safe integer numerator and positive denominator.");
  }
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  const sign = n < 0n ? -1n : 1n;
  const absolute = n < 0n ? -n : n;
  const rounded = (absolute * 2n + d) / (2n * d);
  return toSafeNumber(sign * rounded, "Rounded amount");
}

/** rateUnits = tenths of a basis point; 100000 units = 100%. */
export function calculateLineTaxMinor({ taxableMinor, rateUnits }) {
  if (!Number.isSafeInteger(taxableMinor) || taxableMinor < 0
    || !Number.isSafeInteger(rateUnits) || rateUnits < 0 || rateUnits > 100000) {
    throw new TypeError("Taxable minor units and rateUnits are outside supported integer ranges.");
  }
  const tax = divideBigIntRoundHalfUp(BigInt(taxableMinor) * BigInt(rateUnits), 100000n);
  return toSafeNumber(tax, "Line tax");
}

function divideBigIntRoundHalfUp(numerator, denominator) {
  return (numerator * 2n + denominator) / (2n * denominator);
}

export function calculateInvoiceRoundOff({ lineTotalsMinor, invoiceTotalMinor }) {
  if (!Array.isArray(lineTotalsMinor) || !Number.isSafeInteger(invoiceTotalMinor)
    || lineTotalsMinor.some((amount) => !Number.isSafeInteger(amount))) {
    throw new TypeError("Line totals and invoice total must be safe integer minor units.");
  }
  const sum = lineTotalsMinor.reduce((total, amount) => total + BigInt(amount), 0n);
  const difference = BigInt(invoiceTotalMinor) - sum;
  return { amountMinor: toSafeNumber(difference, "Round-off amount"), accountCode: "ROUND_OFF" };
}

export function calculateRoundOff({ lineTotalMinor, invoiceTotalMinor }) {
  return calculateInvoiceRoundOff({ lineTotalsMinor: [lineTotalMinor], invoiceTotalMinor });
}
