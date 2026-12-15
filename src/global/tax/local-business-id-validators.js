/**
 * Offline format/checksum validators. These do not verify registration status,
 * ownership, tax eligibility, or government-record existence.
 */
import { parseIndianGstin } from "./gstin.js";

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
  const parsed = parseIndianGstin(value);
  if (!parsed.ok) return result("IN", value, false, parsed.message);
  const gstin = parsed.gstin;
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let factor = 2;
  let sum = 0;
  for (let i = gstin.length - 2; i >= 0; i -= 1) {
    const product = alphabet.indexOf(gstin[i]) * factor;
    sum += Math.floor(product / 36) + (product % 36);
    factor = factor === 2 ? 1 : 2;
  }
  const check = alphabet[(36 - (sum % 36)) % 36];
  const valid = check === gstin.at(-1);
  return result("IN", gstin, valid, valid ? "GSTIN structure and checksum are valid locally." : "GSTIN checksum does not match.", gstin);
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
  const code = String(country ?? "").trim().toUpperCase();
  const validator = validators[code];
  if (!validator) return result(code || null, value, false, "Country is not supported.");
  return validator(value);
}
