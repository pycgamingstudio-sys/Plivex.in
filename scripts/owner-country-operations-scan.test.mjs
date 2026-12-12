import test from "node:test";
import assert from "node:assert/strict";
import { runCountryOperationsMatrix } from "./owner-country-operations-scan.mjs";

test("seven-country regression checks exact currencies and known tax capabilities", () => {
  const report=runCountryOperationsMatrix("2026-12-07T00:00:00.000Z");
  assert.equal(report.results.length,101);
  assert.equal(report.summary.currenciesVerified,7);
  assert.equal(report.summary.canadianProvincesVerified,13);
  assert.equal(report.summary.restrictedChecks,7);
  assert.equal(report.summary.failedChecks,0);
  assert.equal(report.status,"Degraded");
  assert.deepEqual(report.summary.taxIssuanceGatedCountries,["IN","US","CA"]);
});

test("each Canadian province has an independent jurisdiction-specific evidence key", () => {
  const report=runCountryOperationsMatrix();
  const provinces=report.results.filter((item)=>item.checkKey.startsWith("canadian_province_rule_available_"));
  assert.equal(provinces.length,13);
  assert.equal(new Set(provinces.map((item)=>item.checkKey)).size,13);
  assert.ok(provinces.every((item)=>item.status==="passed"));
});
