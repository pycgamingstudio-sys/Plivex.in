import { GLOBAL_COUNTRY_CURRENCIES } from "../global/tax/invoice-tax-integration.js";

const normalize = value => String(value || "").trim().toUpperCase();

// Only consume a create intent after the profile agrees with the signed-in workspace.
export function invoiceBaseCurrency(user, profile) {
  const country = normalize(user?.country_code);
  const base = normalize(user?.currency_code);
  if (!user?.workspace_id || !country || !base || profile?.loadError) return "";
  if (country !== normalize(profile?.countryCode) || base !== normalize(profile?.currencyCode)) return "";
  return GLOBAL_COUNTRY_CURRENCIES[country] === base ? base : "";
}
