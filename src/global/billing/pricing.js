// Authoritative country/currency pricing for the Global edition.
// Values are in minor units; no FX conversion is performed.
export const GLOBAL_BILLING = Object.freeze({
  IN: Object.freeze({ currency: "INR", paymentEnabled: true, monthly: Object.freeze({ basic: 19900, pro: 24900 }), yearly: Object.freeze({ basic: 99900, pro: 159900 }) }),
  US: Object.freeze({ currency: "USD", paymentEnabled: true, monthly: Object.freeze({ basic: 599, pro: 999 }) }),
  GB: Object.freeze({ currency: "GBP", paymentEnabled: true, monthly: Object.freeze({ basic: 499, pro: 899 }) }),
  AE: Object.freeze({ currency: "USD", paymentEnabled: true, monthly: Object.freeze({ basic: 517, pro: 953 }) }),
  CA: Object.freeze({ currency: "CAD", paymentEnabled: true, monthly: Object.freeze({ basic: 799, pro: 1299 }) }),
  AU: Object.freeze({ currency: "AUD", paymentEnabled: true, monthly: Object.freeze({ basic: 799, pro: 1499 }) }),
  SG: Object.freeze({ currency: "SGD", paymentEnabled: true, monthly: Object.freeze({ basic: 699, pro: 1299 }) }),
});

// Cashfree is the India provider; international workspaces are routed to Paddle.
export const CASHFREE_CURRENCIES = Object.freeze(["INR"]);

export function getBillingForCountry(countryCode) {
  if (typeof countryCode !== "string") return null;
  return GLOBAL_BILLING[countryCode.trim().toUpperCase()] || null;
}

export function formatPlanPrice(amountMinor, currency, locale) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new TypeError("Invalid minor-unit amount");
  return new Intl.NumberFormat(locale || "en", { style: "currency", currency }).format(amountMinor / 100);
}

export function resolveWorkspaceBillingContext(countryCode, currencyCode) {
  const normalizedCountry = typeof countryCode === "string" ? countryCode.trim().toUpperCase() : "";
  const config = getBillingForCountry(normalizedCountry);
  if (!config) return { ok:false, reason:"country_not_configured", countryCode:normalizedCountry, config:null, currencyCode:"" };
  const normalizedCurrency = typeof currencyCode === "string" ? currencyCode.trim().toUpperCase() : "";
  const expectedWorkspaceCurrency = normalizedCountry === "AE" ? "AED" : config.currency;
  if (normalizedCurrency && normalizedCurrency !== expectedWorkspaceCurrency) {
    return { ok:false, reason:"workspace_currency_mismatch", countryCode:normalizedCountry, expectedCurrency:expectedWorkspaceCurrency, config:null, currencyCode:"" };
  }
  return { ok:true, reason:null, countryCode:normalizedCountry, config, currencyCode:config.currency, workspaceCurrencyCode:expectedWorkspaceCurrency };
}
