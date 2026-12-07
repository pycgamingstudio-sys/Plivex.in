import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { COUNTRY_REGISTRY } from "../src/global/countries/country-registry.js";
import { getTaxCountryProfile, getTaxRuleSet } from "../src/global/tax/tax-rule-registry.js";
import { getGlobalTaxCapability } from "../src/global/tax/global-tax-capabilities.js";
import { calculateGlobalTax } from "../src/global/tax/global-tax-engine.js";
import { GLOBAL_COUNTRY_CURRENCIES, resolveInvoiceCurrencyForWorkspace } from "../src/global/tax/invoice-tax-integration.js";

export const COUNTRY_OPERATIONS_EXPECTED = Object.freeze({
  IN: "INR", US: "USD", GB: "GBP", AE: "AED", CA: "CAD", AU: "AUD", SG: "SGD"
});
export const COUNTRY_OPERATIONS_PROVINCES = Object.freeze([
  "AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"
]);
const STANDARD_RATES = Object.freeze({ GB: 2000, AE: 500, AU: 1000, SG: 900 });

export function runCountryOperationsMatrix(checkedAt = new Date().toISOString()) {
  const results = [];
  const add = (checkKey,country,expected,actual,classification="verified") => {
    const passed = expected === actual;
    results.push({ checkKey,country,status:passed?"passed":"failed",classification,
      expected:String(expected),actual:String(actual) });
  };

  add("country_registry_exact_set","GLOBAL",
    Object.keys(COUNTRY_OPERATIONS_EXPECTED).sort().join(","),
    COUNTRY_REGISTRY.map((item)=>item.code).sort().join(","));
  for (const [country,currency] of Object.entries(COUNTRY_OPERATIONS_EXPECTED)) {
    add("workspace_currency",country,currency,GLOBAL_COUNTRY_CURRENCIES[country]);
    add("invoice_currency",country,currency,resolveInvoiceCurrencyForWorkspace(country));
    add("tax_profile_currency",country,currency,getTaxCountryProfile(country)?.currencyCode);
    add("capability_currency",country,currency,getGlobalTaxCapability(country)?.currencyCode);
  }
  for (const [country,rateBps] of Object.entries(STANDARD_RATES)) {
    const rule=getTaxRuleSet(country,{asOfDate:"2026-11-29"});
    add("standard_rate_rule_available",country,true,rule.ok);
    add("standard_rate_currency",country,COUNTRY_OPERATIONS_EXPECTED[country],rule.rule?.currencyCode);
    add("standard_rate_bps",country,rateBps,rule.rule?.rateBps);
  }
  for (const province of COUNTRY_OPERATIONS_PROVINCES) {
    const rule=getTaxRuleSet("CA",{jurisdictionId:province,asOfDate:"2026-11-29"});
    add(`canadian_province_rule_available_${province}`,"CA",true,rule.ok);
    add(`canadian_province_currency_${province}`,"CA","CAD",rule.rule?.currencyCode);
    add(`canadian_province_identity_${province}`,"CA",province,rule.rule?.jurisdictionId);
    add(`canadian_province_components_${province}`,"CA",true,Boolean(rule.rule?.components?.length)
      && rule.rule.components.every((component)=>Number.isFinite(component.rateBps)));
  }
  add("india_legacy_adapter_guard","IN","INDIA_LEGACY_ADAPTER_REQUIRED",getTaxRuleSet("IN").code,"restricted");
  add("us_jurisdiction_guard","US","JURISDICTION_RULE_REQUIRED",getTaxRuleSet("US").code,"restricted");
  add("canada_province_guard","CA","CANADIAN_PROVINCE_REQUIRED",getTaxRuleSet("CA").code,"restricted");
  add("us_issuance_guard","US","disabled",getGlobalTaxCapability("US").issuance,"restricted");
  add("canada_issuance_guard","CA","disabled",getGlobalTaxCapability("CA").issuance,"restricted");
  add("us_tax_calculation_guard","US","JURISDICTION_RULE_REQUIRED",
    calculateGlobalTax({countryCode:"US",currencyCode:"USD",invoiceDate:"2026-11-29"}).code,"restricted");
  add("canada_tax_calculation_guard","CA","CANADIAN_PROVINCE_REQUIRED",
    calculateGlobalTax({countryCode:"CA",currencyCode:"CAD",invoiceDate:"2026-11-29"}).code,"restricted");
  add("unknown_currency_rejected","GLOBAL","",resolveInvoiceCurrencyForWorkspace("ZZ"));

  const failed=results.filter((item)=>item.status==="failed").length;
  const restricted=results.filter((item)=>item.classification==="restricted").length;
  return {
    checkedAt,scope:"seven-country tax and currency regression",registryVersion:"2026-11-29",
    status:failed>0?"Failed":restricted>0?"Degraded":"Verified healthy",
    summary:{
      totalChecks:results.length,passedChecks:results.length-failed,failedChecks:failed,
      restrictedChecks:restricted,countries:Object.keys(COUNTRY_OPERATIONS_EXPECTED),
      currenciesVerified:7,standardRateCountries:Object.keys(STANDARD_RATES),
      canadianProvincesVerified:COUNTRY_OPERATIONS_PROVINCES.length,
      taxIssuanceGatedCountries:["IN","US","CA"]
    },
    limitation:"This validates current deterministic tax/currency regression and deliberate jurisdiction guards. It is not legal advice, a tax-law update approval, or proof of complete invoice/payment workflows.",
    results
  };
}

export async function writeCountryOperationsReport(report,outputDirectory="health-reports") {
  await mkdir(outputDirectory,{recursive:true});
  await writeFile(resolve(outputDirectory,"country-operations.json"),JSON.stringify(report,null,2));
}

const direct=process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href;
if(direct){
  const report=runCountryOperationsMatrix();
  await writeCountryOperationsReport(report);
  console.log(JSON.stringify({checkedAt:report.checkedAt,status:report.status,summary:report.summary}));
  if(report.status==="Failed") process.exitCode=1;
}
