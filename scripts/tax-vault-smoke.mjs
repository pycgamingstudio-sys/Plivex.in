// Explicit staging-only smoke. Never print auth headers, identifiers or response bodies.
import assert from "node:assert/strict";
import { currencies } from "../supabase/functions/tax-api-integration/domain.ts";
const env = process.env;
const ref = env.TAX_STAGING_REF;
assert.match(ref || "", /^[a-z]{20}$/);
assert.notEqual(ref, "sqzpaiibmfsvarrkwkvb", "Use an isolated staging project");
const url = "https://" + ref + ".supabase.co/functions/v1/tax-api-integration";
const ids = {
  IN: "27AAPFU0939F1ZV",
  AU: env.AU_APPROVED_ABN,
  GB: env.GB_APPROVED_VAT,
  US: "123456789",
  SG: "200312345A",
  AE: "100123456789012",
  CA: "123456789RT0001",
};
const required = [
  "TAX_STAGING_PUBLIC_KEY",
  "AU_APPROVED_ABN",
  "GB_APPROVED_VAT",
  ...Object.keys(currencies).map((c) => "TAX_USER_" + c),
];
for (const k of required) if (!env[k]) throw new Error("Missing " + k);
for (const [country_code, currency_code] of Object.entries(currencies)) {
  const call = async (action, input, overrides = {}) => {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: {
        "Content-Type": "application/json",
        apikey: env.TAX_STAGING_PUBLIC_KEY,
        Authorization: "Bearer " + env["TAX_USER_" + country_code],
      },
      body: JSON.stringify({
        action,
        input,
        country_code,
        currency_code,
        ...overrides,
      }),
    });
    const out = await response.json();
    if (!out.ok && !Object.keys(overrides).length)
      throw new Error(
        country_code + " " + action + " " + (out.error || response.status),
      );
    return out;
  };
  assert.equal(
    (
      await call(
        "rate",
        {},
        { country_code: country_code === "IN" ? "US" : "IN" },
      )
    ).error,
    "COUNTRY_MISMATCH",
  );
  assert.equal(
    (await call("rate", {}, { currency_code: "XXX" })).error,
    "CURRENCY_MISMATCH",
  );
  const rate =
    country_code === "IN"
      ? { taxCode: "GST_18" }
      : country_code === "US"
        ? { postalCode: "30301" }
        : country_code === "CA"
          ? { postalCode: "K1A 0B1" }
          : {};
  const calc = {
    income: 60000,
    region:
      country_code === "CA" ? "ON" : country_code === "GB" ? "england" : "",
  };
  for (const [action, input] of [
    ["rate", rate],
    ["validate", { taxId: ids[country_code] }],
    ["calculate", calc],
  ]) {
    const first = await call(action, input);
    assert.equal(first.country_code, country_code);
    assert.equal(first.meta.degraded, false);
    assert.equal(
      Date.parse(first.meta.expires_at) - Date.parse(first.meta.fetched_at),
      30 * 86400000,
    );
    if (action === "validate") {
      assert.equal(first.data.valid, true);
      assert.equal(
        first.validation_level,
        ["AU", "GB"].includes(country_code)
          ? "LIVE_REGISTRY_VERIFIED"
          : "LOCAL_FORMAT_ONLY",
      );
    } else if (action === "rate")
      assert.ok(Number.isFinite(first.data.rate_percent));
    else {
      assert.equal(first.data.currency, currency_code);
      assert.ok(Number.isFinite(first.data.yearly.net));
    }
    const second = await call(action, input);
    assert.equal(second.meta.cache_status, "HIT_FRESH");
    assert.equal(second.meta.cache_key, first.meta.cache_key);
    assert.ok(JSON.stringify(second.data) === JSON.stringify(first.data));
    console.log(
      country_code,
      action,
      first.meta.provider,
      first.meta.cache_status,
      second.meta.cache_status,
      first.data.tax_year ?? "",
    );
  }
}
