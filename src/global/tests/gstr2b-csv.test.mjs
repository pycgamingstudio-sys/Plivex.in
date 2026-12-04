import test from "node:test";
import assert from "node:assert/strict";
import { parseGstr2bCsv } from "../gstr2b-csv.js";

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
