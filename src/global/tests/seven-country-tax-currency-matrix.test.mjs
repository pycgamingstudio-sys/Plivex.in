import test from "node:test";
import assert from "node:assert/strict";
import { COUNTRY_REGISTRY } from "../countries/country-registry.js";
import { getTaxCountryProfile, getTaxRuleSet } from "../tax/tax-rule-registry.js";
import { getGlobalTaxCapability } from "../tax/global-tax-capabilities.js";
import { calculateGlobalTax } from "../tax/global-tax-engine.js";
import { GLOBAL_COUNTRY_CURRENCIES, resolveInvoiceCurrencyForWorkspace } from "../tax/invoice-tax-integration.js";

const EXPECTED = Object.freeze({
  IN: "INR", US: "USD", GB: "GBP", AE: "AED", CA: "CAD", AU: "AUD", SG: "SGD",
});

test("all seven selectable workspaces resolve to their exact country currency", () => {
  assert.deepEqual(COUNTRY_REGISTRY.map((item) => item.code).sort(), Object.keys(EXPECTED).sort());
  for (const [country, currency] of Object.entries(EXPECTED)) {
    assert.equal(GLOBAL_COUNTRY_CURRENCIES[country], currency, country);
    assert.equal(resolveInvoiceCurrencyForWorkspace(country), currency, country);
    assert.equal(getTaxCountryProfile(country).currencyCode, currency, country);
    assert.equal(getGlobalTaxCapability(country).currencyCode, currency, country);
  }
  assert.equal(resolveInvoiceCurrencyForWorkspace("ZZ"), "");
});

test("tax routing never substitutes a different country rate or currency", () => {
  const expectedStandard = { GB: 2000, AE: 500, AU: 1000, SG: 900 };
  for (const [countryCode, rateBps] of Object.entries(expectedStandard)) {
    const currencyCode = EXPECTED[countryCode];
    const rule = getTaxRuleSet(countryCode, { asOfDate: "2026-11-29" });
    assert.equal(rule.ok, true, countryCode);
    assert.equal(rule.rule.currencyCode, currencyCode, countryCode);
    assert.equal(rule.rule.rateBps, rateBps, countryCode);
  }
  assert.equal(getTaxRuleSet("IN").code, "INDIA_LEGACY_ADAPTER_REQUIRED");
  assert.equal(getTaxRuleSet("US").code, "JURISDICTION_RULE_REQUIRED");
  assert.equal(getTaxRuleSet("CA").code, "CANADIAN_PROVINCE_REQUIRED");
  assert.equal(calculateGlobalTax({ countryCode: "US", currencyCode: "USD", invoiceDate: "2026-11-29" }).code, "JURISDICTION_RULE_REQUIRED");
  assert.equal(calculateGlobalTax({ countryCode: "CA", currencyCode: "CAD", invoiceDate: "2026-11-29" }).code, "CANADIAN_PROVINCE_REQUIRED");
});

test("Canadian GST/HST/PST/QST rules require an exact province and preserve separate components", () => {
  for (const province of ["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"]) {
    const result = getTaxRuleSet("CA", { jurisdictionId: province, asOfDate: "2026-11-29" });
    assert.equal(result.ok, true, province);
    assert.equal(result.rule.currencyCode, "CAD", province);
    assert.equal(result.rule.jurisdictionId, province);
    assert.ok(result.rule.components.length > 0);
    assert.ok(result.rule.components.every((component) => Number.isFinite(component.rateBps)));
  }
  assert.equal(getTaxRuleSet("CA", { jurisdictionId: "XX", asOfDate: "2026-11-29" }).ok, false);
});

test("US sales tax remains jurisdiction-gated rather than using a national rate", () => {
  assert.equal(getTaxRuleSet("US", { asOfDate: "2026-11-29" }).code, "JURISDICTION_RULE_REQUIRED");
  assert.equal(getGlobalTaxCapability("US").issuance, "disabled");
  assert.equal(getGlobalTaxCapability("CA").issuance, "disabled");
});
