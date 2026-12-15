type ApiTaxInput = {
  supabaseUrl: string;
  anonKey: string;
  authorization: string;
  countryCode: string;
  currencyCode: string;
  jurisdictionId: string;
  invoiceDate: string;
  postalCode?: string | null;
  treatment: string;
  taxCategoryId?: string | null;
  nexusConfirmed?: boolean;
  productTaxabilityConfirmed?: boolean;
};

type ApiTaxResolution = {
  provider: string;
  cacheStatus: string;
  degraded: boolean;
  sourceUpdatedAt: string | null;
  component: { id: string; name: string; rateBps: number; source: string; baselineOnly: false };
};

/**
 * API-first tax-rate lookup for supported, safely mappable treatments.
 * Provider rate lookup is not a nexus or product-taxability engine. US results
 * are therefore usable only when the caller explicitly confirms both facts.
 * Unsupported or malformed provider data returns null so the caller can use
 * the published DB catalogue instead; it never creates a zero-rate result.
 */
export async function resolveApiTaxRate(input: ApiTaxInput): Promise<ApiTaxResolution | null> {
  const countryCode = String(input.countryCode || "").toUpperCase();
  if (!["US", "GB", "AU"].includes(countryCode)) return null;
  if (countryCode === "US" && (
    !input.postalCode ||
    input.nexusConfirmed !== true ||
    input.productTaxabilityConfirmed !== true ||
    input.treatment !== "standard"
  )) return null;
  if (countryCode !== "US" && input.treatment !== "standard") return null;
  const endpoint = input.supabaseUrl.replace(/\/$/, "") + "/functions/v1/tax-api-integration";
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": input.authorization,
        "apikey": input.anonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "tax_rate",
        input: {
          countryCode,
          region: input.jurisdictionId,
          postalCode: input.postalCode || undefined,
          effectiveDate: input.invoiceDate,
        },
      }),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let payload: any;
  try { payload = await response.json(); } catch { return null; }
  if (payload?.ok !== true || !payload?.data?.data) return null;
  const providerData = payload.data.data;
  let rate: number;
  let source: string;
  let componentId: string;
  if (countryCode === "US") {
    const raw = Number(providerData.total_rate);
    // TaxAutomator's documented total_rate is a decimal fraction (e.g. 0.0775).
    if (!Number.isFinite(raw) || raw <= 0 || raw > 1) return null;
    rate = raw;
    source = "TaxAutomator";
    componentId = "US_API_TOTAL";
  } else {
    const raw = Number(providerData.standard_rate);
    if (!Number.isFinite(raw) || raw <= 0 || raw > 100) return null;
    rate = raw > 1 ? raw / 100 : raw;
    source = "Avatcado";
    componentId = countryCode + "_API_STANDARD";
  }
  const rateBps = Math.round(rate * 10000);
  if (!Number.isSafeInteger(rateBps) || rateBps <= 0 || rateBps > 10000) return null;
  return {
    provider: String(payload.provider || (countryCode === "US" ? "taxautomator" : "avatcado")),
    cacheStatus: String(payload.cache_status || "UNKNOWN"),
    degraded: payload.degraded === true,
    sourceUpdatedAt: typeof payload.data.source_updated_at === "string" ? payload.data.source_updated_at : null,
    component: {
      id: componentId,
      name: countryCode === "US" ? "Destination sales tax (API rate)" : "Standard tax rate (API)",
      rateBps,
      source,
      baselineOnly: false,
    },
  };
}
