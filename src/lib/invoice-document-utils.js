import { formatMoney } from "./currency.js";
import { getCountryByCode } from "../global/countries/country-registry.js";
export function money(value, currency) { return formatMoney(value, currency); }
export function dateLabel(value, locale = "en-IN") {
  if (!value) return "—";
  return new Date(`${value}T00:00:00`).toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" });
}
export function computeTotal(invoice) {
  const subtotal = invoice.items.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.rate) || 0), 0);
  const discount = Number(invoice.discount) || 0;
  const discountValue = invoice.discountType === "percent" ? subtotal * Math.max(0, discount) / 100 : Math.max(0, discount);
  const taxable = Math.max(0, subtotal - discountValue);
  const taxValue = invoice.items.reduce((sum, item) => {
    const itemSubtotal = Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.rate) || 0);
    const itemDiscount = subtotal > 0 ? discountValue * (itemSubtotal / subtotal) : 0;
    return sum + Math.max(0, itemSubtotal - itemDiscount) * Math.max(0, item.gstRate ?? invoice.taxRate) / 100;
  }, 0);
  if (invoice.globalTaxCalculation && invoice.globalTaxCalculation.status !== "india_legacy") return invoice.globalTaxCalculation.ok ? invoice.globalTaxCalculation.totalMinor / 100 : Math.max(0, taxable);
  return Math.max(0, taxable + taxValue);
}
const nationalPhonePatterns = {
  IN: /^\d{10}$/, US: /^[2-9]\d{2}[2-9]\d{6}$/, CA: /^[2-9]\d{2}[2-9]\d{6}$/,
  GB: /^\d{9,10}$/, AE: /^(?:5\d{8}|[2-479]\d{7})$/, AU: /^[23478]\d{8}$/, SG: /^[3689]\d{7}$/,
};

export function normalizePhone(raw, countryCode = "IN") {
  const phone = String(raw || "").trim();
  if (!/^(?:\+|00)?[\d\s().-]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, "");
  const international = phone.startsWith("+") ? digits : phone.startsWith("00") ? digits.slice(2) : null;
  if (international !== null) return /^[1-9]\d{7,14}$/.test(international) ? international : null;

  const country = getCountryByCode(countryCode);
  const dialCode = country?.phoneCode.slice(1);
  const pattern = nationalPhonePatterns[country?.code];
  if (!dialCode || !pattern) return null;
  const domestic = digits.startsWith("0") && ["IN", "GB", "AE", "AU"].includes(country.code) ? digits.slice(1) : digits;
  if (pattern.test(domestic)) return dialCode + domestic;
  if (digits.startsWith(dialCode) && pattern.test(digits.slice(dialCode.length))) return digits;
  // Older drafts can store bare E.164 digits, including international customer numbers.
  return /^[1-9]\d{10,14}$/.test(digits) ? digits : null;
}
