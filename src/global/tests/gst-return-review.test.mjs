import test from "node:test";
import assert from "node:assert/strict";
import { gstr1ReviewCsv, gstReviewDifference } from "../tax/gst-return-review.js";

test("GSTR-1 review CSV escapes spreadsheet formulas and preserves GST heads",()=>{
  const csv=gstr1ReviewCsv({invoices:[{
    recipient_name:'=SUM(1,2)',invoice_number:"I-1",cgst:"0.01",sgst:"0.01",igst:"0",
  }]});
  assert.ok(csv.includes('"\'=SUM(1,2)"'));
  assert.ok(csv.includes('"cgst","sgst","igst"'));
  assert.ok(csv.includes('"0.01","0.01","0"'));
});
test("GSTR-3B comparison uses decimal arithmetic and preserves the direction of differences",()=>{
  assert.equal(gstReviewDifference("100.0000","100"),"0.0000");
  assert.equal(gstReviewDifference("1","1.0001"),"-0.0001");
  assert.equal(gstReviewDifference("100",""),null);
  assert.equal(gstReviewDifference("99999999999999.9999","99999999999999.9998"),"0.0001");
});
