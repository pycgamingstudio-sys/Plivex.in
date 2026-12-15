import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const resolver = readFileSync(new URL("./supabase-tax-rule-resolver.ts", import.meta.url), "utf8");

test("tax resolver supports the seven configured Main Workspace country currencies", () => {
  const countryCurrency = resolver.match(/const COUNTRY_CURRENCY:\s*Record<string,string>\s*=\s*\{([^}]+)\}/);
  assert.ok(countryCurrency, "country currency registry must exist");
  const pairs = Object.fromEntries([...countryCurrency[1].matchAll(/([A-Z]{2}):\s*"([A-Z]{3})"/g)].map((match) => [match[1], match[2]]));
  assert.deepEqual(pairs, { IN: "INR", US: "USD", GB: "GBP", AE: "AED", CA: "CAD", AU: "AUD", SG: "SGD" });
});

test("tax resolver fails closed to verified rules unless explicit draft-test mode is enabled", () => {
  assert.match(resolver, /const statuses = allowDraft \? \["verified","draft"\] : \["verified"\]/);
  assert.match(resolver, /const verifiedRows = rows\.filter\(\(row: any\) => row\.status === "verified"\)/);
  assert.match(resolver, /mode:first\.status === "verified" \? "verified" : "draft_test"/);
  assert.match(resolver, /isDraftTaxRulesAllowed\(Deno\.env\.get\("ALLOW_DRAFT_TAX_RULES"\)\)/);
});

test("US state baselines remain available only through explicitly gated fallback estimates", () => {
  assert.match(resolver, /US state rows remain available as explicitly unverified fallback estimates/);
  assert.match(resolver, /They must never be promoted to an automatic verified tax calculation/);
  const invoice = readFileSync(new URL("../../save-invoice/index.ts", import.meta.url), "utf8");
  const quotation = readFileSync(new URL("../../workspace-quotation-tax/index.ts", import.meta.url), "utf8");
  assert.match(invoice, /useVerifiedRegistryRule = resolved\.mode === "verified" && \(!baselineOnly \|\| databaseOnlyVerified\)/);
  assert.match(quotation, /US_TAX_CONFIRMATIONS_REQUIRED/);
  assert.match(quotation, /baseline_estimate/);
});

test("Nova Scotia historical invoices fail closed before the 2025 HST reduction", () => {
  assert.match(resolver, /HISTORICAL_RATE_REVIEW_REQUIRED/);
  assert.match(resolver, /invoiceDate < "2025-04-01"/);
});

test("resolved tax components preserve the baseline-only classification flag", () => {
  assert.match(resolver, /baselineOnly:c\.baselineOnly === true/);
  assert.match(resolver, /baselineOnly:boolean/);
});

test("Canadian provincial PST/QST components use jurisdiction primary sources", () => {
  assert.match(resolver, /CANADA_COMPONENT_SOURCES/);
  assert.match(resolver, /bclaws\.gov\.bc\.ca/);
  assert.match(resolver, /gov\.mb\.ca\/finance\/taxation/);
  assert.match(resolver, /sets\.saskatchewan\.ca/);
  assert.match(resolver, /revenuquebec\.ca/);
});

test("tax resolver scopes by country, jurisdiction and effective invoice date", () => {
  assert.match(resolver, /\.eq\("country_code", countryCode\)/);
  assert.match(resolver, /\.eq\("jurisdiction_id", jurisdictionId\)/);
  assert.match(resolver, /\.lte\("effective_from", invoiceDate\)/);
  assert.match(resolver, /effective_to\.gte\./);
  assert.match(resolver, /DESTINATION_JURISDICTION_REQUIRED/);
});

test("Canada federal base reference is excluded to prevent duplicate GST/HST components", () => {
  assert.match(resolver, /if \(countryCode === "CA"\) rows = rows\.filter\(\(row: any\) => row\.tax_code !== "GST_FED_BASE"\)/);
  assert.match(resolver, /countryCode !== "CA" && effectiveRows\.length !== 1/);
});

test("tax resolver rejects malformed, negative and excessive tax components", () => {
  assert.match(resolver, /!Number\.isFinite\(c\.rateBps\) \|\| c\.rateBps < 0 \|\| c\.rateBps > 10000/);
  assert.match(resolver, /totalRateBps > 10000/);
});

test("non-standard tax treatments must resolve through an exact country/category tax code", () => {
  assert.match(resolver, /TAX_CATEGORY_RULE_CODES/);
  assert.match(resolver, /GB_REDUCED_DOMESTIC_FUEL_POWER: "VAT_RED"/);
  assert.match(resolver, /AE_ZERO_RATED_EXPORTS: "VAT_ZERO"/);
  assert.match(resolver, /AU_GST_FREE_BASIC_FOOD: "GST_FREE"/);
  assert.match(resolver, /SG_ZERO_RATED_EXPORTS_INTERNATIONAL_SERVICES: "GST_ZERO"/);
  assert.match(resolver, /UNSUPPORTED_TAX_CATEGORY/);
  assert.match(resolver, /taxCategoryId:taxCategoryId \|\| null/);
});

test("Canadian GST/HST/PST/QST components fail closed when publication statuses are mixed", () => {
  assert.match(resolver, /if \(countryCode === "CA"\)/);
  assert.match(resolver, /verifiedRows\.length === rows\.length/);
  assert.match(resolver, /draftRows\.length === rows\.length/);
  assert.match(resolver, /INCOMPLETE_TAX_RULE_SET/);
});

test("resolver preserves the database's string rule version identifiers", () => {
  assert.match(resolver, /id:string; version:string;/);
});
