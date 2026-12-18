import test from "node:test";
import assert from "node:assert/strict";
import { resolveApiTaxRate } from "./api-tax-source-router.mjs";
import { hasUsInvoiceTaxConfirmations, getTaxRateSource } from "./api-tax-source-router.mjs";

const input = {
  supabaseUrl: "https://example.supabase.co",
  anonKey: "anon",
  authorization: "Bearer user-token",
  countryCode: "GB",
  currencyCode: "GBP",
  jurisdictionId: "GB",
  invoiceDate: "2026-12-15",
  treatment: "standard",
};

test("Avatcado standard percentage is normalized to basis points", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.method, "POST");
    const body = JSON.parse(options.body);
    assert.equal(body.input.countryCode, "GB");
    return new Response(JSON.stringify({
      ok: true, provider: "avatcado", cache_status: "MISS_REFRESHED", degraded: false,
      data: { source_updated_at: "2026-12-01T00:00:00Z", data: { standard_rate: 20, effective_from: "2026-01-01", effective_to: "2027-01-01" } },
    }), { status: 200 });
  };
  try {
    const result = await resolveApiTaxRate(input);
    assert.equal(result.component.rateBps, 2000);
    assert.equal(result.component.source, "Avatcado");
    assert.equal(result.cacheStatus, "MISS_REFRESHED");
  } finally { globalThis.fetch = originalFetch; }
});

test("US API rate requires postal code and explicit nexus and taxability confirmations", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      ok: true, provider: "taxautomator", cache_status: "HIT_FRESH", degraded: false,
      data: { source_updated_at: null, data: { total_rate: 0.0775, effective_period: "[2026-12-15,2026-12-16)" } },
    }), { status: 200 });
  };
  try {
    const us = { ...input, countryCode: "US", jurisdictionId: "GA", postalCode: "30301" };
    assert.equal(await resolveApiTaxRate(us), null);
    assert.equal(calls, 0);
    const result = await resolveApiTaxRate({ ...us, nexusConfirmed: true, productTaxabilityConfirmed: true });
    assert.equal(result.component.rateBps, 775);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test("stale cache response can be used and is explicitly marked degraded", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: true, provider: "avatcado", cache_status: "FALLBACK_STALE", degraded: true,
    data: { source_updated_at: "2026-11-01T00:00:00Z", data: { standard_rate: 0.1, effective_from: "2026-01-01", effective_to: "2027-01-01" } },
  }), { status: 200 });
  try {
    const result = await resolveApiTaxRate({ ...input, countryCode: "AU", currencyCode: "AUD" });
    assert.equal(result.component.rateBps, 1000);
    assert.equal(result.cacheStatus, "FALLBACK_STALE");
    assert.equal(result.degraded, true);
  } finally { globalThis.fetch = originalFetch; }
});

test("Canadian historical API response maps GST and QST components as baseline estimates", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.input.countryCode, "CA");
    assert.equal(body.input.region, "QC");
    return new Response(JSON.stringify({
      ok: true, provider: "canada_sales_tax", cache_status: "MISS_REFRESHED", degraded: false,
      data: {
        source_updated_at: "2026-12-01T00:00:00Z",
        data: [{
          province: "qc", start: "2025-04-01 00:00:00", type: "gst,pst",
          gst: 0.05, pst: 0.09975, applicable: 0.14975,
          source: "https://www.revenuquebec.ca/",
          updated_at: "2026-12-01T00:00:00Z",
        }],
      },
    }), { status: 200 });
  };
  try {
    const result = await resolveApiTaxRate({ ...input, countryCode: "CA", currencyCode: "CAD", jurisdictionId: "QC" });
    assert.equal(result.components.length, 2);
    assert.deepEqual(result.components.map((component) => component.rateBps), [500, 997.5]);
    assert.equal(result.components.every((component) => component.baselineOnly === true), true);
    assert.equal(result.cacheStatus, "MISS_REFRESHED");
  } finally { globalThis.fetch = originalFetch; }
});

test("invalid, zero and unsupported API rates fail closed to DB fallback", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: true, provider: "avatcado", cache_status: "HIT_FRESH", degraded: false,
    data: { source_updated_at: null, data: { standard_rate: 0 } },
  }), { status: 200 });
  try {
    assert.equal(await resolveApiTaxRate(input), null);
    assert.equal(await resolveApiTaxRate({ ...input, countryCode: "CA" }), null);
  } finally { globalThis.fetch = originalFetch; }
});

test("US invoice tax requires city, county, collection obligation, nexus and product taxability", () => {
  const valid = {
    destinationJurisdiction: { city: "Atlanta", county: "Fulton" },
    collectionObligationAttested: true,
    nexusConfirmed: true,
    productTaxabilityConfirmed: true,
  };
  assert.equal(hasUsInvoiceTaxConfirmations(valid), true);
  for (const patch of [
    { destinationJurisdiction: { county: "Fulton" } },
    { destinationJurisdiction: { city: "Atlanta" } },
    { collectionObligationAttested: false },
    { nexusConfirmed: false },
    { productTaxabilityConfirmed: false },
  ]) {
    assert.equal(hasUsInvoiceTaxConfirmations({ ...valid, ...patch }), false);
  }
  assert.equal(hasUsInvoiceTaxConfirmations({ ...valid, destinationJurisdiction: {} }), false);
});

test("seven-country tax routing keeps India, UAE and Singapore on the internal engine", () => {
  for (const country of ["IN", "AE", "SG"]) assert.equal(getTaxRateSource(country), "internal");
  for (const country of ["GB", "US", "CA", "AU"]) assert.equal(getTaxRateSource(country), "api");
  assert.equal(getTaxRateSource("FR"), "unsupported");
});

test("gateway v2 requires matching non-degraded country and postal evidence",async()=>{
 const original=globalThis.fetch;
 const payload={ok:true,country_code:"CA",domain:"rate",meta:{cache_status:"HIT_FRESH",provider:"taxautomator",degraded:false},data:{rate_percent:13,state_code:"ON"}};
 const lookup=()=>resolveApiTaxRate({...input,countryCode:"CA",currencyCode:"CAD",jurisdictionId:"ON",postalCode:"K1A0B1"});
 globalThis.fetch=async()=>Response.json(payload);
 try{
   assert.equal((await lookup()).component.rateBps,1300);
   payload.meta.degraded=true;
   assert.equal(await lookup(),null);
   payload.meta.degraded=false;
   payload.data.state_code="QC";
   assert.equal(await lookup(),null);
   payload.country_code="US";
   assert.equal(await lookup(),null);
 }finally{globalThis.fetch=original}
});
