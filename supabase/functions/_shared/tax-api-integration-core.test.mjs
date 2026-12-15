import test from "node:test";
import assert from "node:assert/strict";
import { canonicalJson, normalizeTaxRequest, validateTaxApiAction, sha256Hex, buildTaxCacheIdentity, normalizeProviderResponse, buildAvatcadoRatesUrl, buildCanadaSalesTaxRatesUrl, buildTaxAutomatorRatesUrl, buildRelTaxRequest, executeWithCache } from "./tax-api-integration-core.mjs";

test("canonical JSON sorts object keys recursively and preserves array order", () => {
  assert.equal(canonicalJson({ z: 1, a: { y: 2, x: 3 }, list: [2, 1] }), '{"a":{"x":3,"y":2},"list":[2,1],"z":1}');
});
test("request normalization is deterministic across aliases and casing", () => {
  assert.deepEqual(
    normalizeTaxRequest({ countryCode: "us", state: "new york", zip: "100 01", taxYear: "2026", income: 100000 }),
    normalizeTaxRequest({ country_code: "US", region: "New York", postalCode: "10001", tax_year: 2026, income: "100000" }),
  );
});
test("cache identity is deterministic and workspace/provider isolated", async () => {
  const input = normalizeTaxRequest({ countryCode: "GB", income: 50000 });
  const first = await buildTaxCacheIdentity("workspace-a", "rel_tax", input);
  assert.deepEqual(first, await buildTaxCacheIdentity("workspace-a", "rel_tax", input));
  assert.notEqual(first.cacheKey, (await buildTaxCacheIdentity("workspace-b", "rel_tax", input)).cacheKey);
  assert.match(first.inputHash, /^[a-f0-9]{64}$/);
});
test("invalid countries, years, dates and amounts fail closed", () => {
  assert.throws(() => normalizeTaxRequest({ countryCode: "ZZ" }), /UNSUPPORTED_COUNTRY/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "IN", taxYear: 1899 }), /INVALID_TAX_YEAR/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "AU", effectiveDate: "15/12/2026" }), /INVALID_EFFECTIVE_DATE/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "AU", effectiveDate: "2026-02-31" }), /INVALID_EFFECTIVE_DATE/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "CA", income: -1 }), /INVALID_INCOME/);
});
test("provider response normalization unwraps data envelope", () => {
  assert.deepEqual(normalizeProviderResponse("avatcado", "GB", { data: { country_code: "GB", standard_rate: 20, updated_at: "2026-12-01T00:00:00Z" } }), {
    provider: "avatcado", country_code: "GB", data: { country_code: "GB", standard_rate: 20, updated_at: "2026-12-01T00:00:00Z" }, source_updated_at: "2026-12-01T00:00:00Z",
  });
});
test("rel.tax numeric options are sent as JSON numbers", () => {
  const input = normalizeTaxRequest({ countryCode: "AE", income: "250000", expenses: "12000", weeklyHours: "38", paidDaysOff: "25" });
  assert.deepEqual(buildRelTaxRequest(input).body, { income: 250000, expenses: 12000, weeklyHours: 38, paidDaysOff: 25 });
});
test("rel.tax country-specific inputs are normalized into its documented body fields", () => {
  const gb = normalizeTaxRequest({ countryCode: "GB", income: 60000, region: "Scotland", studentLoan: "plan2", vatRegistered: true });
  assert.equal(gb.region, "scotland");
  assert.deepEqual(buildRelTaxRequest(gb), {
    url: "https://rel.tax/v1/calculate/gb",
    body: { income: 60000, region: "scotland", studentLoan: "plan2", vatRegistered: true },
  });
  const ca = normalizeTaxRequest({ countryCode: "CA", income: 90000, province: "on", eiOptIn: true, gstRegistered: true });
  assert.equal(ca.calculation.province, "ON");
  assert.equal(buildRelTaxRequest(ca).body.province, "ON");
  const inr = normalizeTaxRequest({ countryCode: "IN", income: 3000000, taxModel: "new_regime" });
  assert.equal(buildRelTaxRequest(inr).body.taxModel, "new_regime");
});
test("tax-rate API rejects historical taxYear unless the provider has a supported effective-date contract", () => {
  const historical = normalizeTaxRequest({ countryCode: "US", postalCode: "90210", taxYear: 2025 });
  assert.throws(() => validateTaxApiAction("tax_rate", historical), /TAX_RATE_TAX_YEAR_NOT_SUPPORTED/);
  const dated = normalizeTaxRequest({ countryCode: "US", postalCode: "90210", effectiveDate: "2025-07-01" });
  assert.equal(validateTaxApiAction("tax_rate", dated), true);
  assert.equal(validateTaxApiAction("payroll_calculation", historical), true);
});

test("TaxAutomator rates adapter uses the documented ZIP and effective-date query", () => {
  const url = new URL(buildTaxAutomatorRatesUrl("30301", "2026-06-07"));
  assert.equal(url.origin, "https://taxautomator.net");
  assert.equal(url.pathname, "/api/v1/rates");
  assert.equal(url.searchParams.get("zip"), "30301");
  assert.equal(url.searchParams.get("date"), "2026-06-07");
  assert.throws(() => buildTaxAutomatorRatesUrl("", "2026-06-07"), /POSTAL_CODE_REQUIRED/);
  assert.throws(() => buildTaxAutomatorRatesUrl("30301", "2026-02-31"), /INVALID_EFFECTIVE_DATE/);
});

test("Avatcado rates adapter uses the documented country path", () => {
  assert.equal(buildAvatcadoRatesUrl("gb"), "https://api.avatcado.com/v1/rates/GB");
  assert.equal(buildAvatcadoRatesUrl("AU"), "https://api.avatcado.com/v1/rates/AU");
  assert.throws(() => buildAvatcadoRatesUrl("US"), /UNSUPPORTED_AVATCADO_COUNTRY/);
});

test("Canadian provincial API adapter uses the documented v3 historical route", () => {
  assert.equal(buildCanadaSalesTaxRatesUrl("qc"), "https://api.salestaxapi.ca/v3/province/qc/historical");
  assert.equal(buildCanadaSalesTaxRatesUrl("NS"), "https://api.salestaxapi.ca/v3/province/ns/historical");
  assert.throws(() => buildCanadaSalesTaxRatesUrl("XX"), /INVALID_CANADIAN_PROVINCE/);
});

test("rel.tax does not receive an undocumented historical taxYear parameter", () => {
  const inputWithYear = normalizeTaxRequest({ countryCode: "US", income: 100000, taxYear: 2026 });
  assert.throws(() => buildRelTaxRequest(inputWithYear), /REL_TAX_YEAR_NOT_SUPPORTED/);
});
test("rel.tax country-specific region and province values fail closed when invalid", () => {
  assert.throws(() => normalizeTaxRequest({ countryCode: "GB", region: "Wales" }), /INVALID_REGION/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "CA", province: "XX" }), /INVALID_PROVINCE/);
});
test("SHA-256 output is a 64-character lowercase digest", async () => assert.match(await sha256Hex("plivex"), /^[a-f0-9]{64}$/));

function fakeRepository(initialRow = null, options = {}) {
  let row = initialRow, hits = 0, reservations = 0, incidents = [], released = 0;
  return {
    get row() { return row; }, get hits() { return hits; }, get reservations() { return reservations; }, get incidents() { return incidents; }, get released() { return released; },
    async read() { return row; }, async incrementHit() { hits++; return true; }, async claim() { return options.claimed !== false; },
    async reserveQuota() { reservations++; return options.quota !== false; },
    async store(args) {
      const changed = !row?.payload_hash || row.payload_hash !== args.payloadHash;
      row = { response_payload: args.responsePayload, payload_hash: args.payloadHash, previous_payload: row?.response_payload ?? null, previous_hash: row?.payload_hash ?? null, value_changed: changed, unchanged_refresh_count: changed ? 0 : (row?.unchanged_refresh_count || 0) + 1, expires_at: new Date(Date.now() + 30 * 86400000).toISOString() };
      return { value_changed: changed, unchanged_refresh_count: row.unchanged_refresh_count };
    },
    async release() { released++; }, async recordIncident(event) { incidents.push(event); },
  };
}
const input = normalizeTaxRequest({ countryCode: "GB", income: 60000 });
test("cache miss reserves quota, fetches once and stores response", async () => {
  const repo = fakeRepository(); let calls = 0;
  const result = await executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => { calls++; return { country: "gb", yearly: { net: 42000 } }; } });
  assert.equal(calls, 1); assert.equal(repo.reservations, 1); assert.equal(result.cache_status, "MISS_REFRESHED"); assert.equal(result.value_changed, true); assert.equal(repo.row.previous_payload, null); assert.equal(repo.released, 1);
});
test("fresh hit increments hit count and skips quota and upstream", async () => {
  const repo = fakeRepository({ response_payload: { cached: true }, expires_at: new Date(Date.now() + 60000).toISOString(), fetched_at: "2026-12-01T00:00:00Z", last_verified_at: "2026-12-01T00:00:00Z" });
  let calls = 0;
  const result = await executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => { calls++; return {}; } });
  assert.equal(result.cache_status, "HIT_FRESH"); assert.equal(repo.hits, 1); assert.equal(repo.reservations, 0); assert.equal(calls, 0);
});
test("expired refresh with unchanged value records same-value refresh", async () => {
  const response = { provider: "rel_tax", country_code: "GB", data: { yearly: { net: 42000 } }, source_updated_at: null };
  const repo = fakeRepository({ response_payload: response, payload_hash: await sha256Hex(response), expires_at: "2020-01-01T00:00:00Z", unchanged_refresh_count: 2 });
  const result = await executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => response });
  assert.equal(result.value_changed, false); assert.equal(result.unchanged_refresh_count, 3); assert.deepEqual(repo.row.previous_payload, response);
});
test("expired refresh with changed value preserves old payload and hash", async () => {
  const oldResponse = { provider: "rel_tax", country_code: "GB", data: { yearly: { net: 42000 } }, source_updated_at: null };
  const repo = fakeRepository({ response_payload: oldResponse, payload_hash: await sha256Hex(oldResponse), expires_at: "2020-01-01T00:00:00Z" });
  const result = await executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => ({ provider: "rel_tax", country_code: "GB", data: { yearly: { net: 41000 } }, source_updated_at: null }) });
  assert.equal(result.value_changed, true); assert.deepEqual(repo.row.previous_payload, oldResponse); assert.equal(repo.row.previous_hash, await sha256Hex(oldResponse));
});
test("upstream failure never uses an expired tax cache and records an incident", async () => {
  const repo = fakeRepository({ response_payload: { old: true }, expires_at: "2020-01-01T00:00:00Z", fetched_at: "2020-01-01T00:00:00Z" });
  await assert.rejects(() => executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => { throw Object.assign(new Error("timeout"), { code: "UPSTREAM_TIMEOUT" }); } }), /UPSTREAM_TIMEOUT/);
  assert.equal(repo.incidents[0].code, "UPSTREAM_TIMEOUT");
});
test("quota exhaustion fails when only an expired cache is available", async () => {
  const repo = fakeRepository({ response_payload: { old: true }, expires_at: "2020-01-01T00:00:00Z" }, { quota: false }); let calls = 0;
  await assert.rejects(() => executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 1, fetcher: async () => { calls++; return {}; } }), /MONTHLY_QUOTA_LIMIT_REACHED/);
  assert.equal(calls, 0);
});
test("provider failure without cached payload returns a structured error", async () => {
  const repo = fakeRepository();
  await assert.rejects(() => executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => { throw Object.assign(new Error("offline"), { code: "UPSTREAM_UNAVAILABLE" }); } }), /UPSTREAM_UNAVAILABLE/);
});

test("fresh-read race falls through to refresh if the atomic hit update says expired", async () => {
  const repo = fakeRepository({ response_payload: { cached: true }, expires_at: new Date(Date.now() + 60000).toISOString() });
  repo.incrementHit = async () => false;
  let calls = 0;
  const result = await executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => { calls++; return { fresh: true }; } });
  assert.equal(calls, 1);
  assert.equal(result.cache_status, "MISS_REFRESHED");
});

test("each retry attempt reserves an additional monthly quota unit", async () => {
  const repo = fakeRepository({ response_payload: { old: true }, expires_at: "2020-01-01T00:00:00Z" });
  let reservations = 0;
  repo.reserveQuota = async () => ++reservations === 1;
  await assert.rejects(() => executeWithCache({
    workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100,
    fetcher: async (beforeRetry) => { await beforeRetry(); return { fresh: true }; },
  }), /MONTHLY_QUOTA_LIMIT_REACHED/);
  assert.equal(reservations, 2);
});

test("Canadian postal codes normalize to the provider's canonical spaced format", () => {
  const compact = normalizeTaxRequest({ countryCode: "CA", postalCode: "m5v2t6" });
  const spaced = normalizeTaxRequest({ countryCode: "ca", postalCode: "M5V 2T6" });
  assert.equal(compact.postalCode, "M5V 2T6");
  assert.deepEqual(compact, spaced);
});

test("fresh cached data remains available if the hit counter RPC fails", async () => {
  const repo = fakeRepository({ response_payload: { cached: true }, expires_at: new Date(Date.now() + 60000).toISOString() });
  repo.incrementHit = async () => { throw new Error("counter unavailable"); };
  let calls = 0;
  const result = await executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => { calls++; return {}; } });
  assert.equal(result.cache_status, "HIT_FRESH");
  assert.equal(result.degraded, true);
  assert.equal(result.warning_code, "CACHE_HIT_UPDATE_FAILED");
  assert.equal(calls, 0);
});
test("provider failure may use only a fresh cache entry matching the exact request", async () => {
  const repo = fakeRepository({ response_payload: { cached: true }, expires_at: new Date(Date.now() + 60000).toISOString() });
  repo.incrementHit = async () => false;
  const result = await executeWithCache({
    workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input,
    repository: repo, quotaLimit: 100,
    fetcher: async () => { throw Object.assign(new Error("offline"), { code: "UPSTREAM_UNAVAILABLE" }); },
  });
  assert.equal(result.cache_status, "FALLBACK_FRESH");
  assert.equal(result.degraded, true);
  assert.deepEqual(result.data, { cached: true });
});

test("incident and lease-release logging failures never allow an expired cache fallback", async () => {
  const repo = fakeRepository({ response_payload: { old: true }, expires_at: "2020-01-01T00:00:00Z" });
  repo.recordIncident = async () => { throw new Error("incident table unavailable"); };
  repo.release = async () => { throw new Error("release RPC unavailable"); };
  await assert.rejects(() => executeWithCache({ workspaceId: "w1", providerKey: "rel_tax", normalizedInput: input, repository: repo, quotaLimit: 100, fetcher: async () => { throw Object.assign(new Error("offline"), { code: "UPSTREAM_UNAVAILABLE" }); } }), /UPSTREAM_UNAVAILABLE/);
});

test("provider normalizer preserves Avatcado array rates and metadata", () => {
  const rates = [{ jurisdiction: "GB", standard_rate: 20 }, { jurisdiction: "GB", reduced_rate: 5 }];
  assert.deepEqual(normalizeProviderResponse("avatcado", "GB", { data: rates, meta: { updated_at: "2026-12-01T00:00:00Z" } }), {
    provider: "avatcado", country_code: "GB", data: rates, source_updated_at: "2026-12-01T00:00:00Z",
  });
});
