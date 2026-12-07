import test from "node:test";
import assert from "node:assert/strict";
import { runCountryOperationsMatrix } from "../../../scripts/owner-country-operations-scan.mjs";
import { validateOwnerCountryOperationsReport } from "./owner-controls-evidence.mjs";

test("accepts the complete 101-check seven-country regression with explicit restrictions", () => {
  const report=runCountryOperationsMatrix("2026-12-07T10:00:00.000Z");
  const validation=validateOwnerCountryOperationsReport(report,Date.parse("2026-12-07T10:01:00.000Z"));
  assert.equal(validation.valid,true,validation.reason);
  assert.equal(validation.report.status,"Degraded");
  assert.equal(validation.report.results.length,101);
});

test("rejects missing, duplicate, unapproved or inconsistent country evidence", () => {
  const report=runCountryOperationsMatrix("2026-12-07T10:00:00.000Z");
  const now=Date.parse("2026-12-07T10:01:00.000Z");
  assert.equal(validateOwnerCountryOperationsReport({...report,results:report.results.slice(0,100)},now).valid,false);
  const duplicate=[...report.results];
  duplicate[1]={...duplicate[0]};
  assert.equal(validateOwnerCountryOperationsReport({...report,results:duplicate},now).valid,false);
  const altered=[...report.results];
  altered[0]={...altered[0],actual:"attacker"};
  assert.equal(validateOwnerCountryOperationsReport({...report,results:altered},now).valid,false);
  const unknown=[...report.results];
  unknown[0]={...unknown[0],country:"ZZ"};
  assert.equal(validateOwnerCountryOperationsReport({...report,results:unknown},now).valid,false);
});
