import test from "node:test";
import assert from "node:assert/strict";
import { gstr2bExceptionCsv, parseGstr2bCsv, parseGstr2bPortalJson } from "../gstr2b-csv.js";

const header="supplier_gstin,invoice_number,invoice_date,taxable_value,cgst,sgst,igst";
const valid="27ABCDE1234F1Z5,INV-001,2026-04-15,1000.00,90,90,0";
const csv=(rows)=>[header,...rows].join("\n");

test("GSTR-2B CSV parses valid GSTIN, invoice date and decimal tax amounts",()=>{
  assert.deepEqual(parseGstr2bCsv(csv([valid]),"2026-04-01","2026-04-30"),[{
    supplier_gstin:"27ABCDE1234F1Z5",invoice_number:"INV-001",invoice_date:"2026-04-15",
    taxable_value:"1000.00",cgst:"90",sgst:"90",igst:"0",
  }]);
});

test("GSTR-2B CSV rejects invalid GSTIN, impossible/out-of-period dates and malformed amounts",()=>{
  assert.throws(()=>parseGstr2bCsv(csv([valid.replace("27ABCDE1234F1Z5","27ABCDE1234F1Z@")]),"2026-04-01","2026-04-30"),/invalid supplier GSTIN/);
  assert.throws(()=>parseGstr2bCsv(csv([valid.replace("2026-04-15","2026-02-30")]),"2026-04-01","2026-04-30"),/invalid date/);
  assert.throws(()=>parseGstr2bCsv(csv([valid.replace("2026-04-15","2026-05-01")]),"2026-04-01","2026-04-30"),/outside the selected period/);
  assert.throws(()=>parseGstr2bCsv(csv([valid.replace(",90,90,0",",NaN,90,0")]),"2026-04-01","2026-04-30"),/invalid cgst/);
  assert.throws(()=>parseGstr2bCsv(csv([valid.replace(",90,90,0",",-1,90,0")]),"2026-04-01","2026-04-30"),/invalid cgst/);
});

test("GSTR-2B CSV preserves large decimal amounts without IEEE-754 rounding",()=>{
  const precise=valid.replace("1000.00","99999999999999.9999").replace(",90,90,0",",0.0001,0.0002,0");
  const [row]=parseGstr2bCsv(csv([precise]),"2026-04-01","2026-04-30");
  assert.equal(row.taxable_value,"99999999999999.9999");
  assert.equal(row.cgst,"0.0001");
  assert.equal(row.sgst,"0.0002");
});

test("GSTR-2B CSV rejects broken quoting, duplicate headers, malformed rows and excess rows",()=>{
  assert.throws(()=>parseGstr2bCsv(header+'\n"27ABCDE1234F1Z5,INV-001',"2026-04-01","2026-04-30"),/unterminated quoted/);
  assert.throws(()=>parseGstr2bCsv(header+",cgst\n"+valid+",1","2026-04-01","2026-04-30"),/unique required columns/);
  assert.throws(()=>parseGstr2bCsv(csv([valid+",extra"]),"2026-04-01","2026-04-30"),/unexpected number of columns/);
  assert.throws(()=>parseGstr2bCsv(csv(Array(5001).fill(valid)),"2026-04-01","2026-04-30"),/5,000 data rows/);
});

test("GSTR-2B CSV reports duplicate invoice rows before a partial import can occur",()=>{
  const duplicate=valid.toLowerCase().replace("inv-001","INV-001").replace("1000.00","1200.00");
  assert.throws(()=>parseGstr2bCsv(csv([valid,duplicate]),"2026-04-01","2026-04-30"),/row 3 duplicates the supplier invoice on row 2/);
  const differentDate=valid.replace("2026-04-15","2026-04-16");
  assert.equal(parseGstr2bCsv(csv([valid,differentDate]),"2026-04-01","2026-04-30").length,2);
});

test("GST Portal JSON binds the recipient and return month, retaining earlier eligible invoices",()=>{
  const data={gstin:"09ABCDE1234F1Z5",rtnprd:"042026",docdata:{
    b2b:[{ctin:"27ABCDE1234F1Z5",inv:[
      {inum:"P-20",dt:"31-03-2026",itcavl:"Y",rev:"N",items:[
        {txval:"100.0100",iamt:"18.0018"},{txval:"10.0000",iamt:"1.8000"},
      ]},
      {inum:"P-21",dt:"15-04-2026",itcavl:"N",txval:100,igst:18},
      {inum:"P-22",dt:"16-04-2026",itcavl:"Y",rev:"Y",txval:100,igst:18},
      {inum:"P-23",dt:"17-04-2026",itcavl:"Y",txval:100,igst:18,cess:1},
    ]}],
    cdnr:[{items:[]}],
  }};
  const input=JSON.stringify({data});
  const preview=parseGstr2bPortalJson(input,"2026-04-01","2026-04-30");
  assert.deepEqual(preview.rows,[{
    supplier_gstin:"27ABCDE1234F1Z5",invoice_number:"P-20",invoice_date:"2026-03-31",
    recipient_gstin:"09ABCDE1234F1Z5",portal_period:"042026",
    taxable_value:"110.0100",cgst:"0.0000",sgst:"0.0000",igst:"19.8018",
  }]);
  assert.deepEqual(preview.excludedSections,["cdnr"]);
  assert.equal(preview.excludedInvoices,3);
  assert.throws(()=>parseGstr2bPortalJson(input,"2026-05-01","2026-05-31"),/reporting period/);
  data.docdata.b2b[0].inv[0].items[0].txval=-1;
  assert.throws(()=>parseGstr2bPortalJson(JSON.stringify({data}),"2026-04-01","2026-04-30"),/invalid or imprecise/);
});

test("GSTR-2B exports manual reviews without moving them into ITC", () => {
  const text = JSON.stringify({ gstin: "09ABCDE1234F1Z5", rtnprd: "042026", docdata: {
    b2b: [{ ctin: "27ABCDE1234F1Z5", inv: [
      { inum: "REVERSE", dt: "15-04-2026", itcavl: "Y", rev: "Y" },
      { inum: "PENDING", dt: "16-04-2026", itcavl: "Y", rev: "N", imsStatus: "P" },
      { inum: "OK", dt: "16-04-2026", itcavl: "Y", rev: "N", txval: "200", iamt: "36" },
    ] }],
    cdnr: { items: [{ ctin: "27ABCDE1234F1Z5", nt: [{ ntnum: "=SUM(1)", ntdt: "17-04-2026" }] }] },
    impg: [{ boeNum: "812345", boeDt: "2026-04-18" }],
    new_section: { details: true },
  } });
  const preview = parseGstr2bPortalJson(text, "2026-04-01", "2026-04-30");
  assert.deepEqual(preview.rows.map(row => row.invoice_number), ["OK"]);
  assert.deepEqual(preview.reviewRows.map(row => row.reason), [
    "Reverse charge or unconfirmed treatment", "IMS pending or rejected",
    "Credit or debit note", "Import of goods", "Review this section on the GST Portal",
  ]);
  const output = gstr2bExceptionCsv(preview);
  assert.match(output, /"09ABCDE1234F1Z5","042026","cdnr","27ABCDE1234F1Z5","'=SUM\(1\)","2026-04-17"/);
  assert.doesNotMatch(output, /"OK"/);
});
