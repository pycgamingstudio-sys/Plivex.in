const SUPPORTED_COUNTRIES = new Set(["IN","US","GB","AE","CA","AU","SG"]);

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

function normalizeAmount(value, fieldName) {
  if (value === undefined || value === null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`INVALID_${fieldName.toUpperCase()}`);
  return number.toString();
}

export function validateTaxApiAction(action, input) {
  if (action === "tax_rate" && input?.taxYear !== null && input?.taxYear !== undefined) {
    // Rate providers expose effective dates inconsistently; never cache a current
    // rate under a historical tax-year identity that the provider did not honor.
    throw new Error("TAX_RATE_TAX_YEAR_NOT_SUPPORTED");
  }
  if (!["tax_rate", "payroll_calculation"].includes(action)) throw new Error("UNSUPPORTED_ACTION");
  return true;
}

export function normalizeTaxRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("INVALID_INPUT");
  const countryCode = String(input.countryCode ?? input.country_code ?? "").trim().toUpperCase();
  if (!SUPPORTED_COUNTRIES.has(countryCode)) throw new Error("UNSUPPORTED_COUNTRY");
  const taxYearRaw = input.taxYear ?? input.tax_year ?? null;
  const taxYear = taxYearRaw === null || taxYearRaw === "" ? null : Number(taxYearRaw);
  if (taxYear !== null && (!Number.isInteger(taxYear) || taxYear < 1900 || taxYear > 2200)) throw new Error("INVALID_TAX_YEAR");
  const regionRaw = String(input.region ?? input.state ?? input.province ?? "").trim().replace(/\s+/g, " ");
  const region = countryCode === "GB" ? regionRaw.toLowerCase() : regionRaw.toUpperCase();
  if (countryCode === "GB" && region && !["england", "scotland"].includes(region)) throw new Error("INVALID_REGION");
  if (countryCode === "CA" && region && !["ON","BC","AB","QC","MB","SK","NS","NB","PE","NL","YT","NT","NU"].includes(region)) throw new Error("INVALID_PROVINCE");
  const compactPostalCode = String(input.postalCode ?? input.zip ?? input.postal_code ?? "").trim().toUpperCase().replace(/\s+/g, "");
  const postalCode = countryCode === "CA" && /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(compactPostalCode)
    ? `${compactPostalCode.slice(0, 3)} ${compactPostalCode.slice(3)}`
    : compactPostalCode;
  const income = normalizeAmount(input.income, "income");
  const amount = normalizeAmount(input.amount, "amount");
  const effectiveDate = input.effectiveDate == null ? null : String(input.effectiveDate).trim();
  if (effectiveDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) throw new Error("INVALID_EFFECTIVE_DATE");
    const parsed = new Date(effectiveDate + "T00:00:00.000Z");
    if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== effectiveDate) throw new Error("INVALID_EFFECTIVE_DATE");
  }

  const calculation = {};
  const allowed = [
    "incomePeriod","expenses","taxModel","starter","hoursExempt","vatRegistered","weeklyHours","paidDaysOff",
    "municipalRate","churchTax","churchRate","qbiDeduction","filingStatus","eiOptIn","gstRegistered",
    "helpDebt","medicareLevyExempt","privateHealth","superRate","entityType","ageGroup","studentLoan",
  ];
  for (const key of allowed) {
    if (input[key] !== undefined) calculation[key] = input[key];
  }
  if (calculation.incomePeriod !== undefined && !["yearly","monthly"].includes(calculation.incomePeriod)) throw new Error("INVALID_INCOME_PERIOD");
  if (calculation.expenses !== undefined) {
    const expenses = Number(calculation.expenses);
    if (!Number.isFinite(expenses) || expenses < 0) throw new Error("INVALID_EXPENSES");
    calculation.expenses = expenses;
  }
  const booleanOptions = ["starter","hoursExempt","vatRegistered","qbiDeduction","eiOptIn","gstRegistered","helpDebt","medicareLevyExempt","privateHealth","churchTax"];
  for (const key of booleanOptions) {
    if (calculation[key] !== undefined && typeof calculation[key] !== "boolean") throw new Error(`INVALID_${key.toUpperCase()}`);
  }
  const numericOptions = ["weeklyHours","paidDaysOff","municipalRate","churchRate","superRate"];
  for (const key of numericOptions) {
    if (calculation[key] !== undefined) {
      const number = Number(calculation[key]);
      if (!Number.isFinite(number) || number < 0) throw new Error(`INVALID_${key.toUpperCase()}`);
      calculation[key] = number;
    }
  }
  const stringOptions = ["taxModel","filingStatus","entityType","ageGroup","studentLoan"];
  for (const key of stringOptions) {
    if (calculation[key] !== undefined && (typeof calculation[key] !== "string" || !calculation[key].trim())) throw new Error(`INVALID_${key.toUpperCase()}`);
  }
  if (countryCode === "GB" && region) calculation.region = region;
  if (countryCode === "CA" && region) calculation.province = region;
  return {
    countryCode, region: region || null, postalCode: postalCode || null, taxYear,
    income, amount, effectiveDate: effectiveDate || null, calculation,
  };
}

/** @param {string} postalCode @param {string | null | undefined} [effectiveDate] */
export function buildTaxAutomatorRatesUrl(postalCode, effectiveDate = null) {
  const postal = String(postalCode || "").trim().toUpperCase();
  if (!postal || postal.length > 16 || !/^[A-Z0-9][A-Z0-9 -]{1,14}[A-Z0-9]$/.test(postal)) {
    throw new Error("POSTAL_CODE_REQUIRED");
  }
  const url = new URL("https://taxautomator.net/api/v1/rates");
  url.searchParams.set("zip", postal);
  if (effectiveDate !== null && effectiveDate !== undefined && effectiveDate !== "") {
    const date = String(effectiveDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("INVALID_EFFECTIVE_DATE");
    const parsed = new Date(date + "T00:00:00.000Z");
    if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) throw new Error("INVALID_EFFECTIVE_DATE");
    url.searchParams.set("date", date);
  }
  return url.toString();
}

export function buildAvatcadoRatesUrl(countryCode) {
  const country = String(countryCode || "").trim().toUpperCase();
  if (!["GB", "AU"].includes(country)) throw new Error("UNSUPPORTED_AVATCADO_COUNTRY");
  return `https://api.avatcado.com/v1/rates/${country}`;
}

export function buildCanadaSalesTaxRatesUrl(province) {
  const code = String(province || "").trim().toLowerCase();
  if (!["ab","bc","mb","nb","nl","ns","nt","nu","on","pe","qc","sk","yt"].includes(code)) {
    throw new Error("INVALID_CANADIAN_PROVINCE");
  }
  return `https://api.salestaxapi.ca/v3/province/${code}/historical`;
}

export function buildRelTaxRequest(input) {
  if (!input?.income) throw new Error("INCOME_REQUIRED");
  if (input.taxYear !== null && input.taxYear !== undefined) throw new Error("REL_TAX_YEAR_NOT_SUPPORTED");
  return {
    url: `https://rel.tax/v1/calculate/${input.countryCode.toLowerCase()}`,
    body: { income: Number(input.income), ...(input.calculation || {}) },
  };
}

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(typeof value === "string" ? value : canonicalJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

export async function buildTaxCacheIdentity(workspaceId, providerKey, normalizedInput) {
  const inputHash = await sha256Hex(normalizedInput);
  const cacheKey = await sha256Hex({ workspaceId, providerKey, inputHash });
  return { inputHash, cacheKey };
}

export function normalizeProviderResponse(providerKey, countryCode, response) {
  if (!response || typeof response !== "object" || Array.isArray(response)) throw new Error("INVALID_PROVIDER_RESPONSE");
  // Avatcado's documented rates endpoint returns { data: [...], meta: {...} }.
  // Preserve arrays as data; unwrapping only object envelopes silently nests the records.
  const envelope = Object.prototype.hasOwnProperty.call(response, "data") ? response.data : response;
  if (envelope === null || typeof envelope !== "object") throw new Error("INVALID_PROVIDER_RESPONSE");
  const updatedAt = typeof envelope.updated_at === "string" ? envelope.updated_at
    : typeof response.meta?.updated_at === "string" ? response.meta.updated_at
    : typeof response.meta?.last_updated === "string" ? response.meta.last_updated
    : null;
  return {
    provider: providerKey,
    country_code: countryCode,
    data: envelope,
    source_updated_at: updatedAt,
  };
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export class CacheExecutionError extends Error {
  constructor(code, status = 0) { super(code); this.code = code; this.status = status; }
}

/** Provider-agnostic, injectable cache lifecycle for deterministic tests. */
export async function executeWithCache({ workspaceId, providerKey, normalizedInput, repository, fetcher, quotaLimit, now = () => Date.now(), wait = delay }) {
  const { cacheKey, inputHash } = await buildTaxCacheIdentity(workspaceId, providerKey, normalizedInput);
  const row = await repository.read(workspaceId, providerKey, cacheKey);
  if (row?.response_payload && row.expires_at && new Date(row.expires_at).getTime() > now()) {
    try {
      const incremented = await repository.incrementHit(workspaceId, providerKey, cacheKey);
      if (incremented) return { ok: true, data: row.response_payload, cache_status: "HIT_FRESH", degraded: false, fetched_at: row.fetched_at, last_verified_at: row.last_verified_at, provider: providerKey };
    } catch {
      return { ok: true, data: row.response_payload, cache_status: "HIT_FRESH", degraded: true, warning_code: "CACHE_HIT_UPDATE_FAILED", fetched_at: row.fetched_at, last_verified_at: row.last_verified_at, provider: providerKey };
    }
  }
  const refreshToken = crypto.randomUUID();
  const fallback = async (code, status = 0) => {
    try { await repository.recordIncident({ workspaceId, providerKey, cacheKey, code, status: status || null }); } catch { /* incident logging must not block a fresh matching-cache fallback */ }
    const cacheExpiresAt = row?.expires_at ? new Date(row.expires_at).getTime() : 0;
    const matchingCacheIsFresh = row?.response_payload && Number.isFinite(cacheExpiresAt) && cacheExpiresAt > now();
    if (matchingCacheIsFresh) return {
      ok: true, data: row.response_payload, cache_status: "FALLBACK_FRESH", degraded: true,
      fetched_at: row.fetched_at, last_verified_at: row.last_verified_at,
      provider: providerKey, warning_code: code,
    };
    throw new CacheExecutionError(code, status);
  };
  let claimed = false;
  try {
    claimed = await repository.claim({ workspaceId, providerKey, cacheKey, inputHash, refreshToken, leaseSeconds: 30 });
  } catch (error) {
    const code = typeof error?.code === "string" ? error.code : "CACHE_REFRESH_CLAIM_FAILED";
    return await fallback(code, Number(error?.status || 0));
  }
  if (!claimed) {
    for (let attempt = 0; attempt < 4; attempt++) {
      await wait(200);
      const latest = await repository.read(workspaceId, providerKey, cacheKey);
      if (latest?.response_payload && latest.expires_at && new Date(latest.expires_at).getTime() > now()) {
        try {
          if (await repository.incrementHit(workspaceId, providerKey, cacheKey)) {
            return { ok: true, data: latest.response_payload, cache_status: "HIT_FRESH", degraded: false, fetched_at: latest.fetched_at, last_verified_at: latest.last_verified_at, provider: providerKey };
          }
        } catch {
          return { ok: true, data: latest.response_payload, cache_status: "HIT_FRESH", degraded: true, warning_code: "CACHE_HIT_UPDATE_FAILED", fetched_at: latest.fetched_at, last_verified_at: latest.last_verified_at, provider: providerKey };
        }
      }
    }
    return await fallback("REFRESH_IN_PROGRESS");
  }
  try {
    if (!await repository.reserveQuota(workspaceId, providerKey, quotaLimit)) throw new CacheExecutionError("MONTHLY_QUOTA_LIMIT_REACHED");
    const beforeRetry = async () => {
      if (!await repository.reserveQuota(workspaceId, providerKey, quotaLimit)) throw new CacheExecutionError("MONTHLY_QUOTA_LIMIT_REACHED");
    };
    const raw = await fetcher(beforeRetry);
    const normalized = raw?.provider && raw?.country_code ? raw : normalizeProviderResponse(providerKey, normalizedInput.countryCode, raw);
    const payloadHash = await sha256Hex(normalized);
    const stored = await repository.store({ workspaceId, providerKey, cacheKey, inputHash, responsePayload: normalized, payloadHash, refreshToken });
    if (!stored) throw new CacheExecutionError("CACHE_WRITE_FAILED");
    const timestamp = new Date(now()).toISOString();
    return { ok: true, data: normalized, cache_status: "MISS_REFRESHED", degraded: false, value_changed: stored.value_changed, unchanged_refresh_count: stored.unchanged_refresh_count, fetched_at: timestamp, last_verified_at: timestamp, provider: providerKey };
  } catch (error) {
    const code = error instanceof CacheExecutionError ? error.code : (typeof error?.code === "string" ? error.code : "UPSTREAM_UNAVAILABLE");
    return await fallback(code, Number(error?.status || 0));
  } finally {
    try { await repository.release({ workspaceId, providerKey, cacheKey, refreshToken }); } catch { /* lease expiration is the recovery path */ }
  }
}
