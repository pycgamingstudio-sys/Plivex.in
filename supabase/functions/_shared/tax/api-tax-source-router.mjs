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
  if (countryCode === "US" && (
    !input.postalCode || input.nexusConfirmed !== true ||
    input.productTaxabilityConfirmed !== true || input.treatment !== "standard"
  )) return null;
  if (countryCode !== "US" && input.treatment !== "standard") return null;
  if (countryCode === "CA" && !input.jurisdictionId) return null;

  const endpoint = String(input.supabaseUrl || "").replace(/\/$/, "") + "/functions/v1/tax-api-integration";
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: input.authorization, apikey: input.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "tax_rate",
        input: {
          countryCode, currencyCode: input.currencyCode, region: input.jurisdictionId,
          postalCode: input.postalCode || undefined, effectiveDate: input.invoiceDate,
        },
      }),
    });
  } catch { return null; }
  if (!response.ok) return null;
  let payload;
  try { payload = await response.json(); } catch { return null; }
  if (payload?.ok !== true) return null;
  if (payload.meta) {
    const { data, meta } = payload;
    if (payload.domain !== "rate" || payload.country_code !== countryCode || meta.degraded !== false
        || meta.cache_status === "FALLBACK_STALE" || !Number.isFinite(data?.rate_percent)) return null;
    if (countryCode === "US" || countryCode === "CA") {
      if (meta.provider !== "taxautomator" || data.state_code !== input.jurisdictionId) return null;
      if (countryCode === "CA") {
        // A combined postal rate cannot replace individually itemised GST/PST.
        // Compare with the reviewed provincial components before issuing.
        const rateBps = Math.round(data.rate_percent * 1000) / 10;
        if (rateBps <= 0 || rateBps > 10000) return null;
        const component = { id:"CA_POSTAL", name:"Combined estimate", source:"TaxAutomator", rateBps, baselineOnly:true };
        return {provider:meta.provider,cacheStatus:meta.cache_status,degraded:false,sourceUpdatedAt:meta.fetched_at,component,components:[component]};
      }
    } else if (meta.provider !== "avatcado") return null;
    payload = {provider:meta.provider,cache_status:meta.cache_status,degraded:false,
      data:{source_updated_at:meta.fetched_at,data:{total_rate:data.rate_percent/100,
        effective_period:data.effective_period,standard_rate:data.rate_percent}}};
  }
  if (!payload?.data?.data) return null;

  const providerData = payload.data.data;
  let rate, source, componentId;
  let components = null;
  let sourceUpdatedAt = typeof payload.data.source_updated_at === "string" ? payload.data.source_updated_at : null;
  if (countryCode === "US") {
    const raw = Number(providerData.total_rate);
    // TaxAutomator returns total_rate as a decimal fraction. Require its
    // documented effective period to cover the invoice date.
    const period = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})?\)$/.exec(String(providerData.effective_period || ""));
    if (!period || input.invoiceDate < period[1] || (period[2] && input.invoiceDate >= period[2])) return null;
    if (!Number.isFinite(raw) || raw <= 0 || raw > 1) return null;
    rate = raw;
    source = "TaxAutomator";
    componentId = "US_API_TOTAL";
  } else if (countryCode === "CA") {
    const province = String(input.jurisdictionId).toLowerCase();
    const records = Array.isArray(providerData) ? providerData : [providerData];
    const eligible = records.filter((record) => {
      const start = String(record?.start || "").slice(0, 10);
      return String(record?.province || "").toLowerCase() === province
        && /^\d{4}-\d{2}-\d{2}$/.test(start) && start <= input.invoiceDate;
    }).sort((a, b) => String(b.start).localeCompare(String(a.start)));
    const record = eligible[0];
    if (!record) return null;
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
    if (!components?.length) return null;
    const total = components.reduce((sum, component) => sum + component.rateBps, 0);
    const applicable = toBps(record.applicable);
    if (applicable === null || Math.abs(total - applicable) > 1) return null;
    source = String(record.source || "Canada sales tax API").slice(0, 500);
    componentId = components.map((component) => component.id).join("+");
    sourceUpdatedAt = typeof record.updated_at === "string" ? record.updated_at : sourceUpdatedAt;
  } else {
    const raw = Number(providerData.standard_rate);
    if (!Number.isFinite(raw) || raw <= 0 || raw > 100) return null;
    const effectiveFrom = String(providerData.effective_from || providerData.valid_from || "");
    const effectiveTo = String(providerData.effective_to || providerData.valid_to || "");
    const hasWindow = /^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) && /^\d{4}-\d{2}-\d{2}$/.test(effectiveTo);
    if (hasWindow ? (input.invoiceDate < effectiveFrom || input.invoiceDate > effectiveTo)
      : input.invoiceDate !== new Date().toISOString().slice(0, 10)) return null;
    rate = raw > 1 ? raw / 100 : raw;
    source = "Avatcado";
    componentId = countryCode + "_API_STANDARD";
  }
  const rateBps = components ? components.reduce((sum, component) => sum + component.rateBps, 0) : Math.round(rate * 100000) / 10;
  if (!Number.isFinite(rateBps) || Math.abs(rateBps * 10 - Math.round(rateBps * 10)) > 1e-7 || rateBps <= 0 || rateBps > 10000) return null;
  const component = components ? components[0] : {
    id: componentId,
    name: countryCode === "US" ? "Destination sales tax (API rate)" : "Standard tax rate (API)",
    rateBps, source, baselineOnly: false,
  };
  return {
    provider: String(payload.provider || (countryCode === "US" ? "taxautomator" : countryCode === "CA" ? "canada_sales_tax" : "avatcado")),
    cacheStatus: String(payload.cache_status || "UNKNOWN"),
    degraded: payload.degraded === true,
    sourceUpdatedAt,
    component,
    components: components || [component],
  };
}
