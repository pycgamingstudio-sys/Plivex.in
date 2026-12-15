/**
 * Offline format/checksum validators. These do not verify registration status,
 * ownership, tax eligibility, or government-record existence.
 */
import { validateIndianGstin } from "./gstin.js";

const result = (country, value, valid, reason, normalizedValue = value) => ({
  isValidFormat: valid, country, normalizedValue, reason,
});

export function validateAbn(value) {
  const normalized = String(value ?? "").replace(/[\s-]/g, "");
  if (!/^\d{11}$/.test(normalized)) return result("AU", value, false, "ABN must contain exactly 11 digits.", normalized);
  const digits = [...normalized].map(Number);
  digits[0] -= 1;
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const checksum = digits.reduce((sum, digit, index) => sum + digit * weights[index], 0);
  return result("AU", normalized, checksum % 89 === 0, checksum % 89 === 0 ? "ABN checksum is valid." : "ABN checksum is invalid.", normalized);
}

/** GSTIN checksum uses the GSTIN base-36 Luhn-style check digit. */
export function validateGstinChecksum(value) {
  const checked = validateIndianGstin(value);
  const normalized = checked.gstin || String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");
  return result("IN", normalized, checked.ok, checked.message || checked.warning, normalized);
}

const validators = Object.freeze({
  IN: (v) => {
    const parsed = validateGstinChecksum(v);
    return result("IN", parsed.normalizedValue, parsed.isValidFormat, parsed.reason, parsed.normalizedValue);
  },
  US: (v) => {
    const n = String(v ?? "").replace(/[\s-]/g, "");
    const valid = /^\d{9}$/.test(n);
    return result("US", n, valid, valid ? "EIN has 9 digits; format only." : "US EIN must contain 9 digits.", n);
  },
  GB: (v) => {
    const n = String(v ?? "").toUpperCase().replace(/[\s-]/g, "");
    const valid = /^(\d{9}|\d{12}|GD\d{3}|HA\d{3}|XI\d{9})$/.test(n);
    return result("GB", n, valid, valid ? "UK VAT number matches a supported structural pattern only." : "Unsupported UK VAT number format.", n);
  },
  AE: (v) => {
    const n = String(v ?? "").replace(/[\s-]/g, "");
    const valid = /^\d{15}$/.test(n);
    return result("AE", n, valid, valid ? "UAE TRN has 15 digits; no checksum/registration lookup performed." : "UAE TRN must contain 15 digits.", n);
  },
  CA: (v) => {
    const n = String(v ?? "").toUpperCase().replace(/[\s-]/g, "");
    const valid = /^(\d{9}|\d{9}(RT|RC|RP)\d{4})$/.test(n);
    return result("CA", n, valid, valid ? "Canadian BN/program-account structure only; checksum and registration are not verified." : "Expected a 9-digit BN or BN plus supported 4-character program account.", n);
  },
  AU: (v) => validateAbn(v),
  SG: (v) => {
    const n = String(v ?? "").toUpperCase().replace(/[\s-]/g, "");
    const valid = /^(\d{8}[A-Z]|\d{9}[A-Z]|[ST]\d{2}[A-Z]{2}\d{4}[A-Z])$/.test(n);
    return result("SG", n, valid, valid ? "UEN matches a supported structural pattern only; checksum/registration not verified." : "Unsupported Singapore UEN format.", n);
  },
});

export function validateBusinessTaxId(country, value) {
  const rawCountry = String(country ?? "").trim().toUpperCase();
  const aliases = Object.freeze({
    INDIA:"IN", IN:"IN", USA:"US", "UNITED STATES":"US", US:"US",
    UK:"GB", "UNITED KINGDOM":"GB", GB:"GB",
    UAE:"AE", "UNITED ARAB EMIRATES":"AE", AE:"AE",
    CANADA:"CA", CA:"CA", AUSTRALIA:"AU", AU:"AU", SINGAPORE:"SG", SG:"SG",
  });
  const code = aliases[rawCountry] || rawCountry;
  const validator = validators[code];
  if (!validator) return result(code || null, value, false, "Country is not supported.");
  return validator(value);
}
