import test from "node:test";
import assert from "node:assert/strict";
import { calculateManualTax } from "../tax/manual-tax-calculator.js";

const base = {
  countryCode: "GB", currencyCode: "GBP", currencyMinorUnits: 2,
  amountMinor: 10000, priceMode: "exclusive", taxTreatment: "standard-rated",
  components: [{ id: "vat", name: "VAT", rateBps: 2000 }],
};

test("manual rate supports exclusive and inclusive amounts with explicit warning", () => {
  const exclusive = calculateManualTax(base);
  assert.equal(exclusive.ok, true);
  assert.equal(exclusive.status, "manual_unverified");
  assert.equal(exclusive.taxMinor, 2000);
  assert.equal(exclusive.totalMinor, 12000);
  const inclusive = calculateManualTax({ ...base, priceMode: "inclusive" });
  assert.equal(inclusive.taxMinor, 1667);
  assert.equal(inclusive.taxableMinor, 8333);
});

test("US and Canada require explicit jurisdiction confirmation", () => {
  assert.equal(calculateManualTax({ ...base, countryCode: "US", currencyCode: "USD" }).code, "JURISDICTION_CONFIRMATION_REQUIRED");
  assert.equal(calculateManualTax({ ...base, countryCode: "CA", currencyCode: "CAD", jurisdictionConfirmed: true }).ok, true);
});

test("manual rates reject invalid components and India uses legacy GST", () => {
  assert.equal(calculateManualTax({ ...base, components: [{ id: "x", rateBps: 10001 }] }).code, "INVALID_COMPONENT");
  assert.equal(calculateManualTax({ ...base, countryCode: "IN", currencyCode: "INR" }).code, "UNSUPPORTED_COUNTRY");
});

test("manual calculator rejects unsafe arithmetic", () => {
  const result = calculateManualTax({ ...base, amountMinor: Number.MAX_SAFE_INTEGER });
  assert.equal(result.ok, false);
});

test("manual calculator requires an explicitly supported treatment", () => {
  assert.equal(calculateManualTax({ ...base, taxTreatment: "" }).code, "UNSUPPORTED_TAX_TREATMENT");
  assert.equal(calculateManualTax({ ...base, taxTreatment: "special scheme" }).code, "UNSUPPORTED_TAX_TREATMENT");
  assert.equal(calculateManualTax({ ...base, taxTreatment: "unknown" }).code, "UNSUPPORTED_TAX_TREATMENT");
  assert.equal(calculateManualTax({ ...base, taxTreatment: "standard-rated" }).ok, true);
});


test("save-invoice bundled manual calculator stays in sync for fractional rates", async () => {
  const { calculateManualTax: calculateEdgeTax } = await import("../../../supabase/functions/save-invoice/_shared/tax/manual-tax-calculator.js");
  const input = {
    countryCode:"CA",currencyCode:"CAD",currencyMinorUnits:2,amountMinor:10000,
    priceMode:"exclusive",taxTreatment:"standard-rated",jurisdictionConfirmed:true,
    components:[{id:"GST",name:"GST",rateBps:500},{id:"QST",name:"QST",rateBps:997.5}],
  };
  const globalResult = calculateManualTax(input);
  const edgeResult = calculateEdgeTax(input);
  assert.equal(edgeResult.ok,true,edgeResult.code);
  assert.deepEqual(edgeResult,globalResult);
  assert.equal(edgeResult.taxMinor,1498);
});
