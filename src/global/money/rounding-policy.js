/**
 * Deterministic money rounding helpers. Inputs/outputs are integer minor units.
 * Policy: round half up; round tax at invoice-line level, then reconcile the
 * invoice total using an explicit round-off amount rather than mutating lines.
 */
export function divideRoundHalfUp(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new TypeError("Expected safe integer numerator and positive denominator.");
  }
  const sign = Math.sign(numerator);
  const absolute = Math.abs(numerator);
  const quotient = Math.floor(absolute / denominator);
  const remainder = absolute % denominator;
  const rounded = quotient + (remainder * 2 >= denominator ? 1 : 0);
  const result = sign * rounded;
  if (!Number.isSafeInteger(result)) throw new RangeError("Rounded amount exceeds safe integer range.");
  return result;
}

export function calculateRoundOff({ lineTotalMinor, invoiceTotalMinor }) {
  if (!Number.isSafeInteger(lineTotalMinor) || !Number.isSafeInteger(invoiceTotalMinor)) {
    throw new TypeError("Totals must be safe integer minor units.");
  }
  return { amountMinor: invoiceTotalMinor - lineTotalMinor, accountCode: "ROUND_OFF" };
}
