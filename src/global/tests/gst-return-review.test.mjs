import test from "node:test";
import assert from "node:assert/strict";
import { estimateGstr3bCreditUse, gstr1ReviewCsv, gstReviewDifference } from "../tax/gst-return-review.js";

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

test("GSTR-3B uses IGST first and directs its remainder to uncovered local liabilities", () => {
  const result = estimateGstr3bCreditUse({ igst: "10", cgst: "50", sgst: "50" }, { igst: "60", cgst: "50", sgst: "0" });
  assert.deepEqual(result.allocations, [
    { credit_head: "igst", liability_head: "igst", amount: "10.0000" },
    { credit_head: "igst", liability_head: "sgst", amount: "50.0000" },
    { credit_head: "cgst", liability_head: "cgst", amount: "50.0000" },
  ]);
  assert.deepEqual(result.remaining_output_tax, { igst: "0.0000", cgst: "0.0000", sgst: "0.0000" });
});

test("GSTR-3B applies local credits to their own heads and then IGST without crossing local heads", () => {
  const result = estimateGstr3bCreditUse({ igst: "0.0002", cgst: "0.0001", sgst: "2" }, { igst: "0", cgst: "0.0004", sgst: "0" });
  assert.deepEqual(result.allocations, [
    { credit_head: "cgst", liability_head: "cgst", amount: "0.0001" },
    { credit_head: "cgst", liability_head: "igst", amount: "0.0002" },
  ]);
  assert.equal(result.remaining_output_tax.sgst, "2.0000");
  assert.equal(result.unused_matched_itc.cgst, "0.0001");
});

test("GSTR-3B retains unused IGST and omits allocation for incomplete or negative inputs", () => {
  const result = estimateGstr3bCreditUse({ igst: "0", cgst: "2", sgst: "1" }, { igst: "5", cgst: "7", sgst: "0" });
  assert.deepEqual(result.unused_matched_itc, { igst: "2.0000", cgst: "7.0000", sgst: "0.0000" });
  assert.ok(result.allocations.every(allocation => allocation.credit_head === "igst"));
  assert.equal(estimateGstr3bCreditUse({ igst: 0, cgst: 0, sgst: 0 }, { igst: 0, cgst: -1, sgst: 0 }), null);
  assert.equal(estimateGstr3bCreditUse({ igst: 0, cgst: 0, sgst: 0 }, { igst: 0, cgst: 0 }), null);
  assert.equal(estimateGstr3bCreditUse({ igst: 1e12, cgst: 0, sgst: 0 }, { igst: 0, cgst: 0, sgst: 0 }), null);
});
