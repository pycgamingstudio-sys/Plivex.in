/**
 * API-first tax-rate lookup for treatments that can be safely mapped.
 * Rate APIs do not establish nexus or product taxability; US use requires
 * explicit caller attestations. Invalid/unavailable API data returns null
 * so the caller can fall back to the published DB rule catalogue.
 */
export async function resolveApiTaxRate(input) {
  const countryCode = String(input.countryCode || "").toUpperCase();
  if (!["US", "GB", "AU"].includes(countryCode)) return null;
  if (countryCode === "US" && (
    !input.postalCode ||
    input.nexusConfirmed !== true ||
    input.productTaxabilityConfirmed !== true ||
    input.treatment !== "standard"
  )) return null;
  if (countryCode !== "US" && input.treatment !== "standard") return null;

  const endpoint = String(input.supabaseUrl || "").replace(/\/$/, "") + "/functions/v1/tax-api-integration";
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: input.authorization,
        apikey: input.anonKey,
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
  let payload;
  try { payload = await response.json(); } catch { return null; }
  if (payload?.ok !== true || !payload?.data?.data) return null;

  const providerData = payload.data.data;
  let rate;
  let source;
  let componentId;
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
