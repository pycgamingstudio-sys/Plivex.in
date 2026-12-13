import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { buildGstr1OfflineWorkbook, encodeGstr1Workbook } from "../tax/gstr1-offline-workbook.js";

const gstin="27ABCDE1234F1Z5";
const normal={id:"example-document",number:"PV-1001",date:"2026-11-04",sellerGstin:gstin,buyerGstin:"29AAAAA0000A1Z5",pos:"29",currency:"INR",
  journalId:"example-posted-journal",totalMinor:12980000,journalTaxMinor:1980000,journalTotalMinor:12980000,
  lines:[{hsn:"610910",uqc:"PCS-PIECES",description:"Shirts",quantity:100,rate:18,taxableMinor:11000000,igstMinor:1980000,cgstMinor:0,sgstMinor:0,cessMinor:0}]};
const options={gstin,from:"2026-11-01",to:"2026-11-30",rule:{verified:true,from:"2026-04-01",to:"2027-03-31",b2clThresholdMinor:10000000,source:"Synthetic accountant-reviewed classification fixture"}};

test("GSTR-1 generates V2.2 B2B/B2CL/B2CS, credit note and separate HSN worksheet columns",()=>{
  const result=buildGstr1OfflineWorkbook({...options,documents:[normal,
    {...normal,number:"PV-1002",buyerGstin:""},
    {...normal,number:"PV-1003",buyerGstin:"",pos:"27",lines:[{...normal.lines[0],igstMinor:0,cgstMinor:990000,sgstMinor:990000}]},
    {...normal,number:"CN-010",noteType:"C"},
    {...normal,number:"CN-011",noteType:"C",buyerGstin:"",originalInvoiceMinor:12980000},
  ]});
  assert.equal(result.sheets["b2b,sez,de"][4][2],"PV-1001");
  assert.equal(result.sheets.b2cl[4][0],"PV-1002");
  assert.equal(result.sheets.b2cs[4][0],"OE");
  assert.equal(result.sheets.cdnr[4][4],"C");
  assert.equal(result.sheets.cdnur[4][0],"B2CL");
  assert.equal(result.sheets["hsn(b2b)"][3][5],"Rate");
  assert.equal(result.sheets["hsn(b2b)"][4][3],0);
  assert.equal(result.evidence[0].journalId,"example-posted-journal");
  const files=unzipSync(encodeGstr1Workbook(result.sheets));
  assert.match(strFromU8(files["xl/workbook.xml"]),/hsn\(b2c\)/);
  assert.match(strFromU8(files["xl/worksheets/sheet1.xml"]),/r="A4".*GSTIN\/UIN of Recipient/);
});

test("GSTR-1 refuses to discard unsupported or unmatched source records",()=>{
  assert.throws(()=>buildGstr1OfflineWorkbook({...options,rule:{...options.rule,verified:false},documents:[normal]}),/accountant/);
  assert.throws(()=>buildGstr1OfflineWorkbook({...options,documents:[{...normal,journalTaxMinor:1}]}),/do not reconcile/);
  assert.throws(()=>buildGstr1OfflineWorkbook({...options,documents:[{...normal,pos:""}]}),/place of supply/);
  assert.throws(()=>buildGstr1OfflineWorkbook({...options,documents:[{...normal,number:"CN-018",noteType:"C",lines:[]}]}),/missing or invalid HSN/);
});
