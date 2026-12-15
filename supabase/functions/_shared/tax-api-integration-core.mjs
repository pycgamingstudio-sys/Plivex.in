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

export function normalizeTaxRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("INVALID_INPUT");
  const countryCode = String(input.countryCode ?? input.country_code ?? "").trim().toUpperCase();
  if (!SUPPORTED_COUNTRIES.has(countryCode)) throw new Error("UNSUPPORTED_COUNTRY");
  const taxYearRaw = input.taxYear ?? input.tax_year ?? null;
  const taxYear = taxYearRaw === null || taxYearRaw === "" ? null : Number(taxYearRaw);
  if (taxYear !== null && (!Number.isInteger(taxYear) || taxYear < 1900 || taxYear > 2200)) throw new Error("INVALID_TAX_YEAR");
  const region = String(input.region ?? input.state ?? input.province ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  const postalCode = String(input.postalCode ?? input.zip ?? input.postal_code ?? "").trim().toUpperCase().replace(/\s+/g, "");
  const income = normalizeAmount(input.income, "income");
  const amount = normalizeAmount(input.amount, "amount");
  const effectiveDate = input.effectiveDate == null ? null : String(input.effectiveDate).trim();
  if (effectiveDate && !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) throw new Error("INVALID_EFFECTIVE_DATE");

  const calculation = {};
  const allowed = ["incomePeriod","expenses","taxModel","starter","hoursExempt","vatRegistered","weeklyHours","paidDaysOff","municipalRate","churchTax","churchRate","qbiDeduction"];
  for (const key of allowed) {
    if (input[key] !== undefined) calculation[key] = input[key];
  }
  if (calculation.incomePeriod !== undefined && !["yearly","monthly"].includes(calculation.incomePeriod)) throw new Error("INVALID_INCOME_PERIOD");
  if (calculation.expenses !== undefined && (!Number.isFinite(Number(calculation.expenses)) || Number(calculation.expenses) < 0)) throw new Error("INVALID_EXPENSES");
  return {
    countryCode, region: region || null, postalCode: postalCode || null, taxYear,
    income, amount, effectiveDate: effectiveDate || null, calculation,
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
  const envelope = response.data && typeof response.data === "object" && !Array.isArray(response.data)
    ? response.data : response;
  return {
    provider: providerKey,
    country_code: countryCode,
    data: envelope,
    source_updated_at: typeof envelope.updated_at === "string" ? envelope.updated_at : null,
  };
}
