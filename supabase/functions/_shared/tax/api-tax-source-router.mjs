const API_TAX_COUNTRIES = new Set(["GB", "US", "CA", "AU"]);
const INTERNAL_TAX_COUNTRIES = new Set(["IN", "AE", "SG"]);

/** Keep provider routing explicit: these three countries always use Plivex's internal tax rules. */
export function getTaxRateSource(countryCode) {
  const code = String(countryCode || "").trim().toUpperCase();
  if (INTERNAL_TAX_COUNTRIES.has(code)) return "internal";
  if (API_TAX_COUNTRIES.has(code)) return "api";
  return "unsupported";
}

export function hasUsInvoiceTaxConfirmations(taxConfig) {
  const jurisdiction = taxConfig?.destinationJurisdiction || {};
  return Boolean(String(jurisdiction.city || "").trim())
    && Boolean(String(jurisdiction.county || "").trim())
    && taxConfig?.collectionObligationAttested === true
    && taxConfig?.nexusConfirmed === true
    && taxConfig?.productTaxabilityConfirmed === true;
}

/**
 * API-first tax-rate lookup for treatments that can be safely mapped.
 * Rate APIs do not establish nexus or product taxability; US use requires
 * explicit caller attestations. Invalid/unavailable API data returns null
 * so the caller can fall back to the published DB rule catalogue.
 */
export async function resolveApiTaxRate(input) {
  const countryCode = String(input.countryCode || "").toUpperCase();
  if (!["US", "GB", "CA", "AU"].includes(countryCode)) return null;
  if (countryCode === "US" && input.treatment !== "standard") return null;
  if (countryCode !== "US" && input.treatment !== "standard") return null;
  if (countryCode === "US" && (!input.postalCode || input.nexusConfirmed !== true || input.productTaxabilityConfirmed !== true)) {
    throw new Error("US_TAX_PROVIDER_INPUT_REQUIRED");
  }
  if (countryCode === "CA" && !input.jurisdictionId) throw new Error("CANADIAN_PROVINCE_REQUIRED");

  const endpoint = String(input.supabaseUrl || "").replace(/\/$/, "") + "/functions/v1/tax-api-integration";
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: input.authorization, apikey: input.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "tax_rate",
        input: {
          countryCode, region: input.jurisdictionId,
          postalCode: input.postalCode || undefined, effectiveDate: input.invoiceDate,
        },
      }),
    });
  } catch { throw new Error("TAX_API_PROVIDER_UNAVAILABLE"); }
  if (!response.ok) throw new Error("TAX_API_PROVIDER_UNAVAILABLE");
  let payload;
  try { payload = await response.json(); } catch { throw new Error("TAX_API_INVALID_RESPONSE"); }
  if (payload?.ok !== true || !payload?.data?.data) throw new Error("TAX_API_INVALID_RESPONSE");
  if (payload.cache_status === "FALLBACK_STALE"
    || (payload.degraded === true && payload.cache_status !== "FALLBACK_FRESH")) {
    throw new Error("TAX_API_CACHE_NOT_FRESH");
  }

  const providerData = payload.data.data;
  let rate, source, componentId;
  let components = null;
  let sourceUpdatedAt = typeof payload.data.source_updated_at === "string" ? payload.data.source_updated_at : null;
  let effectiveFrom = null;
  let effectiveTo = null;
  if (countryCode === "US") {
    const raw = Number(providerData.total_rate);
    // TaxAutomator returns total_rate as a decimal fraction. Require its
    // documented effective period to cover the invoice date.
    const period = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/.exec(String(providerData.effective_period || ""));
    if (!period || input.invoiceDate < period[1] || input.invoiceDate >= period[2]) throw new Error("TAX_API_RATE_OUTSIDE_EFFECTIVE_PERIOD");
    effectiveFrom = period[1];
    effectiveTo = period[2];
    if (!Number.isFinite(raw) || raw <= 0 || raw > 1) throw new Error("TAX_API_INVALID_RATE");
    rate = raw;
    source = "TaxAutomator";
    componentId = "US_API_TOTAL";
  } else if (countryCode === "CA") {
    const province = String(input.jurisdictionId).toLowerCase();
    const records = Array.isArray(providerData) ? providerData : [providerData];
    const eligible = records.filter((record) => {
      const start = String(record?.start || "").slice(0, 10);
      const end = String(record?.end || record?.effective_to || "").slice(0, 10);
      return String(record?.province || "").toLowerCase() === province
        && /^\d{4}-\d{2}-\d{2}$/.test(start) && start <= input.invoiceDate
        && (!end || (/^\d{4}-\d{2}-\d{2}$/.test(end) && input.invoiceDate < end));
    }).sort((a, b) => String(b.start).localeCompare(String(a.start)));
    const record = eligible[0];
    if (!record) throw new Error("TAX_API_RATE_NOT_FOUND_FOR_PROVINCE_DATE");
    const toBps = (value) => {
      const number = Number(value);
      return Number.isFinite(number) && number >= 0 && number <= 1 ? Math.round(number * 100000) / 10 : null;
    };
    const hst = toBps(record.hst);
    const gst = toBps(record.gst);
    const pst = toBps(record.pst);
    if (hst !== null && hst > 0) {
      components = [{ id: "CA_HST", name: "HST", rateBps: hst, source: String(record.source || "Canada sales tax API").slice(0, 500), baselineOnly: true }];
    } else {
      if (gst !== null && gst > 0) components = [{ id: "CA_GST", name: "GST", rateBps: gst, source: String(record.source || "Canada sales tax API").slice(0, 500), baselineOnly: true }];
      if (pst !== null && pst > 0) components = [...(components || []), { id: "CA_PST", name: "PST/QST/RST", rateBps: pst, source: String(record.source || "Canada sales tax API").slice(0, 500), baselineOnly: true }];
    }
    if (!components?.length) throw new Error("TAX_API_INVALID_CANADIAN_COMPONENTS");
    const total = components.reduce((sum, component) => sum + component.rateBps, 0);
    const applicable = toBps(record.applicable);
    if (applicable === null || Math.abs(total - applicable) > 1) throw new Error("TAX_API_CANADIAN_TOTAL_MISMATCH");
    source = String(record.source || "Canada sales tax API").slice(0, 500);
    componentId = components.map((component) => component.id).join("+");
    effectiveFrom = String(record.start || "").slice(0, 10);
    effectiveTo = String(record.end || record.effective_to || "").slice(0, 10) || null;
    sourceUpdatedAt = typeof record.updated_at === "string" ? record.updated_at : sourceUpdatedAt;
  } else {
    const raw = Number(providerData.standard_rate);
    if (!Number.isFinite(raw) || raw <= 0 || raw > 100) throw new Error("TAX_API_INVALID_RATE");
    const providerEffectiveFrom = String(providerData.effective_from || providerData.valid_from || "");
    const providerEffectiveTo = String(providerData.effective_to || providerData.valid_to || "");
    const hasFrom = /^\d{4}-\d{2}-\d{2}$/.test(providerEffectiveFrom);
    const hasTo = /^\d{4}-\d{2}-\d{2}$/.test(providerEffectiveTo);
    if (hasFrom && input.invoiceDate < providerEffectiveFrom) throw new Error("TAX_API_RATE_OUTSIDE_EFFECTIVE_PERIOD");
    if (hasTo && input.invoiceDate > providerEffectiveTo) throw new Error("TAX_API_RATE_OUTSIDE_EFFECTIVE_PERIOD");
    if (!hasFrom || !hasTo) {
      if (input.invoiceDate !== new Date().toISOString().slice(0, 10)) throw new Error("TAX_API_RATE_OUTSIDE_EFFECTIVE_PERIOD");
    }
    effectiveFrom = hasFrom ? providerEffectiveFrom : null;
    effectiveTo = hasTo ? providerEffectiveTo : null;
    rate = raw > 1 ? raw / 100 : raw;
    source = "Avatcado";
    componentId = countryCode + "_API_STANDARD";
  }
  const rateBps = components ? components.reduce((sum, component) => sum + component.rateBps, 0) : Math.round(rate * 10000);
  if (!Number.isFinite(rateBps) || Math.abs(rateBps * 10 - Math.round(rateBps * 10)) > 1e-7 || rateBps <= 0 || rateBps > 10000) {
    throw new Error("TAX_API_INVALID_RATE");
  }
  const component = components ? components[0] : {
    id: componentId,
    name: countryCode === "US" ? "Destination sales tax (ZIP-level API estimate)" : "Standard tax rate (API)",
    rateBps, source, baselineOnly: countryCode === "US",
  };
  return {
    provider: String(payload.provider || (countryCode === "US" ? "taxautomator" : countryCode === "CA" ? "canada_sales_tax" : "avatcado")),
    cacheStatus: String(payload.cache_status || "UNKNOWN"),
    degraded: payload.degraded === true,
    sourceUpdatedAt,
    effectiveFrom,
    effectiveTo,
    component,
    components: components || [component],
  };
}
