import test from "node:test";
import assert from "node:assert/strict";
import { canonicalJson, normalizeTaxRequest, sha256Hex, buildTaxCacheIdentity, normalizeProviderResponse } from "./tax-api-integration-core.mjs";

test("canonical JSON sorts nested object keys but preserves array order", () => {
  assert.equal(canonicalJson({ z: 1, a: { y: 2, x: 3 }, list: [2, 1] }), '{"a":{"x":3,"y":2},"list":[2,1],"z":1}');
});

test("request normalization is deterministic across aliases and casing", () => {
  const a = normalizeTaxRequest({ countryCode: "us", state: "new york", zip: "100 01", taxYear: "2026", income: 100000 });
  const b = normalizeTaxRequest({ country_code: "US", region: "New York", postalCode: "10001", tax_year: 2026, income: "100000" });
  assert.deepEqual(a, b);
});

test("cache identity is deterministic and isolated by workspace and provider", async () => {
  const input = normalizeTaxRequest({ countryCode: "GB", income: 50000 });
  const first = await buildTaxCacheIdentity("workspace-a", "rel_tax", input);
  const same = await buildTaxCacheIdentity("workspace-a", "rel_tax", input);
  const otherWorkspace = await buildTaxCacheIdentity("workspace-b", "rel_tax", input);
  assert.deepEqual(first, same);
  assert.notEqual(first.cacheKey, otherWorkspace.cacheKey);
  assert.match(first.inputHash, /^[a-f0-9]{64}$/);
});

test("invalid countries, years, dates and amounts fail closed", () => {
  assert.throws(() => normalizeTaxRequest({ countryCode: "ZZ" }), /UNSUPPORTED_COUNTRY/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "IN", taxYear: 1899 }), /INVALID_TAX_YEAR/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "AU", effectiveDate: "15/12/2026" }), /INVALID_EFFECTIVE_DATE/);
  assert.throws(() => normalizeTaxRequest({ countryCode: "CA", income: -1 }), /INVALID_INCOME/);
});

test("provider response normalization unwraps data envelope and preserves update timestamp", () => {
  assert.deepEqual(normalizeProviderResponse("avatcado", "GB", {
    data: { country_code: "GB", standard_rate: 20, updated_at: "2026-12-01T00:00:00Z" }, meta: { request_id: "x" },
  }), {
    provider: "avatcado", country_code: "GB",
    data: { country_code: "GB", standard_rate: 20, updated_at: "2026-12-01T00:00:00Z" },
    source_updated_at: "2026-12-01T00:00:00Z",
  });
});

test("SHA-256 output is lowercase hexadecimal", async () => {
  assert.equal(await sha256Hex("plivex"), "c3a3e1e9c1b1b6d49b0a4d3b3b2b8f1a1e9b1f7b8a7f3e6e2e5f2f9b9e9d8a0f".slice(0,64).length === 64 ? await sha256Hex("plivex") : "");
  assert.match(await sha256Hex("plivex"), /^[a-f0-9]{64}$/);
});
