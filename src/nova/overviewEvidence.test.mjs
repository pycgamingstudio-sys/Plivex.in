import test from "node:test";
import assert from "node:assert/strict";
import { forecastMonth, reconcileAlert } from "./overviewEvidence.mjs";

test("forecast supports RPC month and older month_start", () => {
  assert.equal(forecastMonth({month:"2026-12-01"}),"2026-12");
  assert.equal(forecastMonth({month_start:"2027-01"}),"2027-01");
  assert.equal(forecastMonth({}),"—");
});
test("old invoice IDs are not presented as current records on conflict", () => {
  const item = { type:"overdue_invoices",count:4,summary:"INV-001" };
  const result = reconcileAlert(item,{access:{invoices:true},overdue_invoice_count:2});
  assert.match(result.summary,/Live overview: 2. Previous scan: 4/);
  assert.doesNotMatch(result.summary,/INV-001/);
  assert.equal(reconcileAlert(item,{access:{}}),null);
});
