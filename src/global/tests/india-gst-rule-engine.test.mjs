import test from "node:test";
import assert from "node:assert/strict";
import { INDIA_GST_EXPECTED_RULE_COUNT, validateIndiaGstRulePack, evaluateIndiaGstRules } from "../tax/india-gst-rule-engine.js";

const makePack = () => Array.from({ length:INDIA_GST_EXPECTED_RULE_COUNT }, (_, index) => ({
  id:"TEST-RULE-" + String(index + 1).padStart(2,"0"),
  version:"test-v1", countryCode:"IN", currencyCode:"INR",
  effectiveFrom:"2026-04-01", effectiveTo:null,
  sourceUrl:"https://cbic-gst.gov.in/",
  treatment:"standard",
  components:[{id:"IGST",taxType:"IGST",rateUnits:18000}],
  priority:index === 0 ? 10 : 1,
  when:[{field:"supplyType",op:"eq",value:index === 0 ? "interstate" : "never"}],
}));

test("requires exactly 88 unique source-backed rules and rejects incomplete packs", () => {
  assert.equal(INDIA_GST_EXPECTED_RULE_COUNT, 88);
  assert.equal(validateIndiaGstRulePack(makePack()).ok, true);
  assert.equal(validateIndiaGstRulePack(makePack().slice(0,87)).code, "INDIA_GST_RULE_COUNT_REQUIRED");
});

test("evaluates a unique matching local rule and calculates integer minor-unit tax", () => {
  const result = evaluateIndiaGstRules({
    rules:makePack(),
    context:{invoiceDate:"2026-12-01",supplyType:"interstate"},
    taxableMinor:10000,
  });
  assert.equal(result.ok, true);
  assert.equal(result.taxMinor, 1800);
  assert.equal(result.ruleSnapshot.id, "TEST-RULE-01");
});

test("fails closed when rule matches are missing or ambiguous", () => {
  const rules=makePack();
  assert.equal(evaluateIndiaGstRules({rules,context:{invoiceDate:"2026-12-01",supplyType:"unknown"},taxableMinor:10000}).code,"INDIA_GST_RULE_NOT_FOUND");
  rules[1].when=[{field:"supplyType",op:"eq",value:"interstate"}];
  rules[1].priority=10;
  assert.equal(evaluateIndiaGstRules({rules,context:{invoiceDate:"2026-12-01",supplyType:"interstate"},taxableMinor:10000}).code,"INDIA_GST_RULE_AMBIGUOUS");
});
