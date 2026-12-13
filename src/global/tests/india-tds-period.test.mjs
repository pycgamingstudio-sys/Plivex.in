import test from "node:test";
import assert from "node:assert/strict";
import { tdsFilingDetails, tdsReviewCsv } from "../../../supabase/functions/_shared/tax/india-tds-period.mjs";

test("TDS rules use the earlier credit or payment across the 2026 transition",()=>{
  assert.deepEqual(tdsFilingDetails({
    deductionDate:"2026-04-03",creditDate:"2026-03-31",paymentDate:"2026-04-03",section:"194C",form:"26Q",
  }),{period:{financial_year:"2025-26",quarter:"Q4"},statement_form:"26Q",section_reference:null});
  const current={deductionDate:"2026-04-03",creditDate:"2026-04-02",paymentDate:"2026-04-03",section:"393(1)",reference:"6(I)",form:"140"};
  assert.deepEqual(tdsFilingDetails(current),{period:{financial_year:"2026-27",quarter:"Q1"},statement_form:"140",section_reference:"6(I)"});
  assert.equal(tdsFilingDetails({...current,section:"194C",form:"26Q"}),null);
  assert.equal(tdsFilingDetails({...current,reference:""}),null);
  assert.equal(tdsFilingDetails({...current,creditDate:null,paymentDate:null}),null);
  assert.equal(tdsFilingDetails({...current,form:"144"}),null);
});

test("TDS review export carries challan data and neutralizes spreadsheet formulas",()=>{
  const csv=tdsReviewCsv([{deductee_name:'=cmd("sample")',statement_form:"140",challan_number:"12345",tds_amount_minor:275}]);
  assert.match(csv,/"statement_form"/);
  assert.ok(csv.includes('"\'=cmd(""sample"")"'));
  assert.match(csv,/"275"/);
  assert.match(csv,/"12345"/);
});

test("salary uses the payment date even when credited before the transition",()=>{
  const dates={deductionDate:"2026-04-01",creditDate:"2026-03-31",paymentDate:"2026-04-01"};
  assert.deepEqual(tdsFilingDetails({...dates,section:"392",form:"138"}),{
    period:{financial_year:"2026-27",quarter:"Q1"},statement_form:"138",section_reference:null,
  });
  assert.equal(tdsFilingDetails({...dates,section:"192",form:"24Q"}),null);
});
