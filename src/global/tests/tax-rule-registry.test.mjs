import test from "node:test";
import assert from "node:assert/strict";
import {
  TAX_ENGINE_VERSION,
  TAX_RULE_CATALOG_VERSION,
  getTaxCountryProfile,
  getTaxRuleSet,
  listTaxCountryProfiles,
  listTaxRuleSets,
  normalizeTaxCountryCode,
  validateTaxRuleSnapshot,
} from "../tax/tax-rule-registry.js";
import { getCountryStandardRateRule } from "../tax/standard-rate-rules.js";
import { calculateGlobalTax } from "../tax/global-tax-engine.js";

test("tax engine and catalogue expose explicit semantic versions", () => {
  assert.equal(TAX_ENGINE_VERSION, "1.0.0");
  assert.match(TAX_RULE_CATALOG_VERSION, /^\d{4}\.\d{2}\.\d+$/);
});

test("all seven selectable countries have an explicit tax readiness profile", () => {
  const profiles = listTaxCountryProfiles();
  assert.deepEqual(profiles.map((profile) => profile.countryCode).sort(), ["AE", "AU", "CA", "GB", "IN", "SG", "US"]);
  for (const profile of profiles) {
    assert.ok(profile.taxSystem);
    assert.ok(profile.currencyCode);
    assert.ok(profile.ruleMode);
    assert.ok(profile.issuance);
    assert.ok(profile.coverage);
  }
});

test("only four previously reviewed standard-rate baselines are available", () => {
  const expected = { GB: 2000, AE: 500, AU: 1000, SG: 900 };
  for (const [countryCode, rateBps] of Object.entries(expected)) {
    const result = getTaxRuleSet(countryCode, { asOfDate: "2026-11-15" });
    assert.equal(result.ok, true, countryCode);
    assert.equal(result.rule.rateBps, rateBps, countryCode);
    assert.equal(result.rule.version, "2026.11");
    assert.equal(result.rule.reviewedOn, "2026-11-14");
    assert.equal(result.rule.coverage, "standard-rate-only");
    assert.ok(result.rule.sourceAuthority);
    assert.ok(result.rule.components.length);
  }
});

test("India, US and Canada never receive an invented national Global rate", () => {
  assert.equal(getTaxRuleSet("IN").code, "INDIA_LEGACY_ADAPTER_REQUIRED");
  assert.equal(getTaxRuleSet("US").code, "JURISDICTION_RULE_REQUIRED");
  assert.equal(getTaxRuleSet("CA").code, "CANADIAN_PROVINCE_REQUIRED");
  assert.equal(getCountryStandardRateRule("US"), null);
  assert.equal(getCountryStandardRateRule("CA"), null);
});

test("Canadian province rules include federal and general provincial sales-tax components", () => {
  const expected = {
    AB: 500, BC: 1200, MB: 1200, NB: 1500, NL: 1500, NS: 1400,
    NT: 500, NU: 500, ON: 1300, PE: 1500, QC: 1497.5, SK: 1100, YT: 500,
  };
  for (const [province, rateBps] of Object.entries(expected)) {
    const result = getTaxRuleSet("CA", { jurisdictionId: province, asOfDate: "2026-11-20" });
    assert.equal(result.ok, true, province);
    assert.equal(result.rule.rateBps, rateBps, province);
    assert.equal(result.rule.jurisdictionId, province);
    assert.ok(result.rule.components.every((component) => component.source.startsWith("https://")));
  }
  assert.deepEqual(
    getTaxRuleSet("CA", { jurisdictionId: "BC", asOfDate: "2026-11-20" }).rule.components.map((item) => [item.name, item.rateBps]),
    [["GST", 500], ["PST", 700]],
  );
  assert.deepEqual(
    getTaxRuleSet("CA", { jurisdictionId: "QC", asOfDate: "2026-11-20" }).rule.components.map((item) => [item.name, item.rateBps]),
    [["GST", 500], ["QST", 997.5]],
  );
});

test("Canadian fractional QST rate calculates exactly with integer minor-unit arithmetic", () => {
  const result = calculateGlobalTax({
    countryCode: "CA", jurisdictionId: "QC", jurisdictionAttestedByUser: true,
    collectionObligationAttestedByUser: true,
    currencyCode: "CAD", currencyMinorUnits: 2, amountMinor: 10000,
    invoiceDate: "2026-11-20",
    sellerRegistration: {
      verified: false, attestedByUser: true, status: "registered",
      registrationNumber: "CA-QC-123", effectiveFrom: "2026-01-01",
    },
    placeOfSupplyVerified: true, placeOfSupply: "QC",
    taxCategoryVerified: true, taxCategory: "standard-rated",
    treatment: "standard", priceMode: "exclusive",
  });
  assert.equal(result.ok, true, result.message || result.code);
  assert.equal(result.taxMinor, 1498);
  assert.equal(result.totalMinor, 11498);
  assert.deepEqual(result.components.map((item) => item.rateBps), [500, 997.5]);
});

test("unsupported and malformed country codes fail closed", () => {
  assert.equal(getTaxRuleSet("DE").code, "COUNTRY_TAX_NOT_CONFIGURED");
  assert.equal(getTaxRuleSet("ZZ").code, "COUNTRY_TAX_NOT_CONFIGURED");
  assert.equal(getTaxRuleSet("USA").code, "INVALID_COUNTRY_CODE");
  assert.equal(getTaxRuleSet(null).code, "INVALID_COUNTRY_CODE");
  assert.equal(normalizeTaxCountryCode(" gb "), "GB");
});

test("rule selection validates invoice dates and legal effective windows", () => {
  assert.equal(getTaxRuleSet("GB", { asOfDate: "2026-02-30" }).code, "INVALID_RULE_AS_OF_DATE");
  assert.equal(getTaxRuleSet("GB", { asOfDate: "2011-01-03" }).code, "NO_EFFECTIVE_TAX_RULE");
  assert.equal(getTaxRuleSet("GB", { asOfDate: "2011-01-04" }).ok, true);
  assert.equal(getTaxRuleSet("SG", { asOfDate: "2023-12-31" }).code, "NO_EFFECTIVE_TAX_RULE");
  assert.equal(getTaxRuleSet("SG", { asOfDate: "2024-01-01" }).ok, true);
});

test("callers receive defensive copies and cannot mutate catalogue rules", () => {
  const first = getTaxRuleSet("GB");
  first.rule.components[0].rateBps = 1;
  first.rule.components.push({ id: "fake", rateBps: 1 });
  first.rule.source = "https://example.invalid";
  assert.equal(getTaxRuleSet("GB").rule.rateBps, 2000);
  assert.equal(getTaxRuleSet("GB").rule.components.length, 1);
  assert.equal(listTaxRuleSets().length, 4);
  const profiles = listTaxCountryProfiles();
  profiles[0].countryCode = "ZZ";
  assert.equal(getTaxCountryProfile("IN").countryCode, "IN");
});

test("existing standard-rate adapter preserves the evaluator contract", () => {
  const result = getCountryStandardRateRule("GB");
  assert.equal(result.verified, true);
  assert.equal(result.countryCode, "GB");
  assert.equal(result.components[0].rateBps, 2000);
  assert.equal(result.components[0].source, result.source);
});

test("global tax calculation preserves engine and catalogue provenance in its invoice snapshot", () => {
  const result = calculateGlobalTax({
    countryCode: "GB", currencyCode: "GBP", currencyMinorUnits: 2, amountMinor: 10000,
    invoiceDate: "2026-11-15",
    sellerRegistration: {
      verified: false, attestedByUser: true, status: "registered",
      registrationNumber: "GB-REG-123", effectiveFrom: "2026-01-01",
    },
    placeOfSupplyVerified: true, placeOfSupply: "GB",
    taxCategoryVerified: true, taxCategory: "standard-rated",
    treatment: "standard", priceMode: "exclusive",
  });
  assert.equal(result.ok, true);
  assert.equal(result.engineVersion, TAX_ENGINE_VERSION);
  assert.equal(result.ruleSnapshot.catalogVersion, TAX_RULE_CATALOG_VERSION);
  assert.equal(result.ruleSnapshot.sourceAuthority, "UK HM Revenue & Customs");
  assert.equal(result.ruleSnapshot.coverage, "standard-rate-only");
});


test("Canadian province rule snapshots accept official provincial sources and fractional QST rates", () => {
  const quebec = getTaxRuleSet("CA", { jurisdictionId: "QC", asOfDate: "2026-11-20" });
  assert.equal(quebec.ok, true);
  const quebecSnapshot = validateTaxRuleSnapshot({
    ...quebec.rule,
    verified: true,
    reviewedBy: "Plivex tax rule review",
  });
  assert.equal(quebecSnapshot.ok, true, quebecSnapshot.code);
  assert.equal(quebecSnapshot.rule.components[1].rateBps, 997.5);

  const britishColumbia = getTaxRuleSet("CA", { jurisdictionId: "BC", asOfDate: "2026-11-20" });
  const bcSnapshot = validateTaxRuleSnapshot({
    ...britishColumbia.rule,
    verified: true,
    reviewedBy: "Plivex tax rule review",
  });
  assert.equal(bcSnapshot.ok, true, bcSnapshot.code);
});


test("Supabase tax-rule resolver preserves fractional Canadian QST components", async () => {
  const source = "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate.html";
  const rows = [
    { country_code:"CA", jurisdiction_id:"QC", currency_code:"CAD", tax_code:"CA-QC-GST", version:"2026.11", treatment:"standard", effective_from:"2025-04-01", effective_to:null, reviewed_on:"2026-11-20", reviewed_by:"review", source_url:source, components:[{id:"CA-QC-GST",name:"GST",rateBps:500,source}], status:"verified" },
    { country_code:"CA", jurisdiction_id:"QC", currency_code:"CAD", tax_code:"CA-QC-QST", version:"2026.11", treatment:"standard", effective_from:"2025-04-01", effective_to:null, reviewed_on:"2026-11-20", reviewed_by:"review", source_url:"https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/collecting-gst-and-qst/calculating-the-taxes/", components:[{id:"CA-QC-QST",name:"QST",rateBps:997.5,source:"https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/collecting-gst-and-qst/calculating-the-taxes/"}], status:"verified" },
  ];
  const supabase = { schema: () => ({ from: () => {
    const query = { select(){return this;}, eq(){return this;}, in(){return this;}, lte(){return this;}, or(){return this;}, order(){return Promise.resolve({data:rows,error:null});} };
    return query;
  }})};
  const { resolveSupabaseTaxRuleAsync } = await import("../tax/tax-rule-registry.js");
  const result = await resolveSupabaseTaxRuleAsync(supabase,{countryCode:"CA",jurisdictionId:"QC",invoiceDate:"2026-11-20"});
  assert.equal(result.ok,true,result.code);
  assert.equal(result.rule.components[1].rateBps,997.5);
  assert.deepEqual(result.rule.components.map(x=>x.name),["GST","QST"]);
});

test("manual tax calculator uses exact integer arithmetic for fractional basis-point rates", async () => {
  const { calculateManualTax } = await import("../tax/manual-tax-calculator.js");
  const result = calculateManualTax({
    countryCode:"CA",currencyCode:"CAD",currencyMinorUnits:2,amountMinor:10000,
    priceMode:"exclusive",taxTreatment:"standard-rated",jurisdictionConfirmed:true,
    components:[{id:"GST",name:"GST",rateBps:500},{id:"QST",name:"QST",rateBps:997.5}],
  });
  assert.equal(result.ok,true,result.code);
  assert.equal(result.taxMinor,1498);
  assert.equal(result.totalMinor,11498);
  assert.equal(result.components[1].rateUnits,9975);
});


test("database resolver labels draft fallback explicitly and never prefers draft over verified", async () => {
  const source = "https://www.gov.uk/vat-rates";
  const makeRow = (status, rateBps) => ({
    country_code:"GB",jurisdiction_id:"GB",currency_code:"GBP",tax_code:"GB-VAT-STANDARD",
    version:"test-2026",treatment:"standard",effective_from:"2026-01-01",effective_to:null,
    reviewed_on:"2026-11-20",reviewed_by:"review",source_url:source,
    components:[{id:"GB-VAT",name:"VAT",rateBps,source}],status,
  });
  const resolve = async (rows, allowDraft) => {
    const supabase = { schema: () => ({ from: () => {
      const query = { select(){return this;},eq(){return this;},in(){return this;},lte(){return this;},or(){return this;},order(){return Promise.resolve({data:rows,error:null});} };
      return query;
    }})};
    const { resolveSupabaseTaxRuleAsync } = await import("../tax/tax-rule-registry.js");
    return resolveSupabaseTaxRuleAsync(supabase,{countryCode:"GB",invoiceDate:"2026-11-20",allowDraft});
  };
  const verifiedWins = await resolve([makeRow("draft",2100),makeRow("verified",2000)],true);
  assert.equal(verifiedWins.ok,true);
  assert.equal(verifiedWins.mode,"verified");
  assert.equal(verifiedWins.rule.components[0].rateBps,2000);
  const draftOnly = await resolve([makeRow("draft",2000)],true);
  assert.equal(draftOnly.ok,true);
  assert.equal(draftOnly.mode,"draft_test");
  assert.equal(draftOnly.rule.status,"draft");
  assert.equal((await resolve([makeRow("draft",2000)],false)).ok,false);
});


test("save-invoice bundled tax registry accepts the same fractional QST rows", async () => {
  const { normalizeSupabaseTaxRuleRow: normalizeEdgeRow } = await import("../../../supabase/functions/save-invoice/_shared/tax/tax-rule-registry.js");
  const row = {
    country_code:"CA",jurisdiction_id:"QC",currency_code:"CAD",tax_code:"CA-QC-QST",
    version:"2026.11",treatment:"standard",effective_from:"2025-04-01",effective_to:null,
    reviewed_on:"2026-11-20",reviewed_by:"review",source_url:"https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/collecting-gst-and-qst/calculating-the-taxes/",
    components:[{id:"CA-QC-QST",name:"QST",rateBps:997.5}],status:"verified",
  };
  const normalized = normalizeEdgeRow(row);
  assert.ok(normalized);
  assert.equal(normalized.components[0].rateBps,997.5);
});
