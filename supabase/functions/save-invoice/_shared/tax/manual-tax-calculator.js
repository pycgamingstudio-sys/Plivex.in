// Bundled copy for the save-invoice Edge Function. Keep in sync with src/global/tax/manual-tax-calculator.js.
/**
 * Explicit user-selected tax calculation for non-India Global invoices.
 * Results are intentionally marked manual_unverified: user-entered rates are
 * not official tax advice and do not establish registration or collection duties.
 */
import { isSupportedManualTaxTreatment } from "./tax-treatment-policy.js";

const CURRENCY_MINOR_UNITS = Object.freeze({ USD: 2, GBP: 2, AED: 2, CAD: 2, AUD: 2, SGD: 2 });
const fail = (code, message) => ({ ok: false, status: "needs_review", code, message });
const BASIS = 100000n;
const roundHalfUp = (numerator, denominator) => (numerator + denominator / 2n) / denominator;
const safeNumber = (value) => value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
  ? Number(value) : null;

export function calculateManualTax(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("INVALID_INPUT", "Manual tax input is required.");
  const countryCode = String(input.countryCode || "").toUpperCase();
  if (!["US", "GB", "AE", "CA", "AU", "SG"].includes(countryCode)) return fail("UNSUPPORTED_COUNTRY", "Manual Global tax is unavailable for this country; India uses its existing GST path.");
  const currencyCode = String(input.currencyCode || "").toUpperCase();
  if (!Object.hasOwn(CURRENCY_MINOR_UNITS, currencyCode) || CURRENCY_MINOR_UNITS[currencyCode] !== input.currencyMinorUnits) return fail("INVALID_CURRENCY", "A supported country currency and its minor-unit precision are required.");
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 0) return fail("INVALID_AMOUNT", "Amount must be a non-negative safe integer in minor units.");
  if (!["inclusive", "exclusive"].includes(input.priceMode)) return fail("PRICE_MODE_REQUIRED", "Choose whether the entered price includes tax.");
  if (!isSupportedManualTaxTreatment(input.taxTreatment)) return fail("UNSUPPORTED_TAX_TREATMENT", "Only standard-rated supplies are supported for manual tax components.");
  if (!Array.isArray(input.components) || input.components.length < 1 || input.components.length > 8) return fail("INVALID_COMPONENTS", "Enter one to eight tax components.");
  const ids = new Set();
  for (const item of input.components) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id.trim()
      || ids.has(item.id) || !Number.isFinite(item.rateBps) || !Number.isInteger(item.rateBps * 10)
      || item.rateBps < 0 || item.rateBps > 10000) {
      return fail("INVALID_COMPONENT", "Each component needs a unique ID and a rate from 0% to 100%, in increments of 0.001%.");
    }
    ids.add(item.id);
  }
  if ((countryCode === "US" || countryCode === "CA") && input.jurisdictionConfirmed !== true) return fail("JURISDICTION_CONFIRMATION_REQUIRED", "Confirm the applicable state/province and local jurisdiction before entering manual rates.");
  const rateUnits = input.components.reduce((sum, item) => sum + Math.round(item.rateBps * 10), 0);
  if (rateUnits > Number(BASIS)) return fail("COMBINED_RATE_TOO_HIGH", "Combined manual tax rate cannot exceed 100%.");
  const amount = BigInt(input.amountMinor), rate = BigInt(rateUnits);
  const taxable = input.priceMode === "exclusive" ? amount : roundHalfUp(amount * BASIS, BASIS + rate);
  const total = input.priceMode === "exclusive" ? amount + roundHalfUp(amount * rate, BASIS) : amount;
  const tax = total - taxable;
  const taxableMinor = safeNumber(taxable), totalMinor = safeNumber(total), taxMinor = safeNumber(tax);
  if ([taxableMinor, totalMinor, taxMinor].some((value) => value === null)) return fail("AMOUNT_OUT_OF_RANGE", "Calculated totals exceed supported limits.");
  const components = input.components.map((item) => ({
    id: item.id, name: String(item.name || item.id), rateBps: item.rateBps,
    rateUnits: Math.round(item.rateBps * 10),
    amountMinor: safeNumber(roundHalfUp(taxable * BigInt(Math.round(item.rateBps * 10)), BASIS)),
    source: "user-entered",
  }));
  if (components.some((item) => item.amountMinor === null)) return fail("AMOUNT_OUT_OF_RANGE", "Tax component exceeds safe integer limits.");
  const calculated = components.reduce((sum, item) => sum + item.amountMinor, 0);
  components[components.length - 1].amountMinor += taxMinor - calculated;
  return {
    ok: true, status: "manual_unverified",
    warning: "User-selected rates are not independently verified. Confirm tax treatment and collection obligations with an appropriate tax professional or official source.",
    countryCode, currencyCode, currencyMinorUnits: input.currencyMinorUnits,
    priceMode: input.priceMode, taxableMinor, taxMinor, totalMinor, components,
  };
}
