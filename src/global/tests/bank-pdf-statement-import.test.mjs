import test from "node:test";
import assert from "node:assert/strict";
import { jsPDF } from "jspdf";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { matchesPdfStatementBalances,parseBankPdfTable } from "../banking/pdf-statement-table.js";

function sampleStatement({includeHeader=true,ambiguous=false}={}) {
  const document = new jsPDF({unit:"pt"});
  document.setFontSize(10);
  const labels = [["Date",40],["Description",155],["Debit",350],["Credit",425],["Balance",500]];
  for (const [text,x] of labels) if (includeHeader) document.text(text,x,90);
  document.text("01/12/2026",40,110);
  document.text("Customer transfer",155,110);
  document.text(ambiguous?"5.00":"—",365,110,{align:"right"});
  document.text("125.50",450,110,{align:"right"});
  document.text("225.50",535,110,{align:"right"});
  document.text("02/12/2026",40,130);
  document.text("Rent",155,130);
  document.text("20.00",375,130,{align:"right"});
  document.text("—",450,130,{align:"right"});
  document.text("205.50",535,130,{align:"right"});
  return new Uint8Array(document.output("arraybuffer"));
}

async function textPages(data) {
  const task=getDocument({data,isEvalSupported:false,standardFontDataUrl:undefined});
  try {
    const document=await task.promise;
    const page=await document.getPage(1);
    return [(await page.getTextContent()).items];
  } finally { await task.destroy(); }
}

test("text PDF import extracts dated debits and credits and preserves page provenance",async()=>{
  const preview=parseBankPdfTable(await textPages(sampleStatement()),{dateFormat:"dmy"});
  assert.deepEqual(preview.rows.map(row=>[row.date,row.description,row.direction,row.amount,row.rawRow.pdfpage]),[
    ["2026-12-01","Customer transfer","credit",125.50,"1"],
    ["2026-12-02","Rent","debit",20,"1"],
  ]);
  assert.equal(preview.errors.length,0);
  assert.ok(matchesPdfStatementBalances({rows:preview.rows,opening:"100.00",closing:"205.50"}));
  assert.equal(matchesPdfStatementBalances({rows:preview.rows,opening:"100.00",closing:"225.50"}),false);
  assert.equal(matchesPdfStatementBalances({rows:preview.rows,opening:"",closing:"105.50"}),false);
});

test("text PDF parser declines unrecognized pages and flags rows with both debit and credit",async()=>{
  const noHeader=await textPages(sampleStatement({includeHeader:false}));
  assert.throws(()=>parseBankPdfTable(noHeader,{dateFormat:"dmy"}),/no supported transaction table/);
  const preview=parseBankPdfTable(await textPages(sampleStatement({ambiguous:true})),{dateFormat:"dmy"});
  assert.equal(preview.errors.length,1);
  assert.match(preview.errors[0].reason,/only one may be positive/);
});
