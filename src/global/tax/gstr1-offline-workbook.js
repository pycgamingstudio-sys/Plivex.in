import { strToU8, zipSync } from "fflate";
import { getIndianGstinState, parseIndianGstin } from "./gstin.js";

// GST Returns Offline Tool v3.2.4, GSTR1_Excel_Workbook_Template_V2.2.xlsx, row 4.
const headings = {
  "b2b,sez,de": ["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Reverse Charge", "Applicable % of Tax Rate", "Invoice Type", "E-Commerce GSTIN", "Rate", "Taxable Value", "Cess Amount"],
  b2cl: ["Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"],
  b2cs: ["Type", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"],
  cdnr: ["GSTIN/UIN of Recipient", "Receiver Name", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Reverse Charge", "Note Supply Type", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"],
  cdnur: ["UR Type", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"],
  "hsn(b2b)": ["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"],
  "hsn(b2c)": ["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"],
};
const unitCodes = new Map([["BAG", "BAG-BAGS"], ["BAL", "BAL-BALE"], ["BDL", "BDL-BUNDLES"], ["BKL", "BKL-BUCKLES"], ["BOU", "BOU-BILLION OF UNITS"], ["BOX", "BOX-BOX"], ["BTL", "BTL-BOTTLES"], ["BUN", "BUN-BUNCHES"], ["CAN", "CAN-CANS"], ["CBM", "CBM-CUBIC METERS"], ["CCM", "CCM-CUBIC CENTIMETERS"], ["CMS", "CMS-CENTIMETERS"], ["CTN", "CTN-CARTONS"], ["DOZ", "DOZ-DOZENS"], ["DRM", "DRM-DRUMS"], ["GGK", "GGK-GREAT GROSS"], ["GMS", "GMS-GRAMMES"], ["GRS", "GRS-GROSS"], ["GYD", "GYD-GROSS YARDS"], ["KGS", "KGS-KILOGRAMS"], ["KLR", "KLR-KILOLITRE"], ["KME", "KME-KILOMETRE"], ["LTR", "LTR-LITRES"], ["MLT", "MLT-MILILITRE"], ["MTR", "MTR-METERS"], ["MTS", "MTS-METRIC TON"], ["NOS", "NOS-NUMBERS"], ["OTH", "OTH-OTHERS"], ["PAC", "PAC-PACKS"], ["PCS", "PCS-PIECES"], ["PRS", "PRS-PAIRS"], ["QTL", "QTL-QUINTAL"], ["ROL", "ROL-ROLLS"], ["SET", "SET-SETS"], ["SQF", "SQF-SQUARE FEET"], ["SQM", "SQM-SQUARE METERS"], ["SQY", "SQY-SQUARE YARDS"], ["TBS", "TBS-TABLETS"], ["TGM", "TGM-TEN GROSS"], ["THD", "THD-THOUSANDS"], ["TON", "TON-TONNES"], ["TUB", "TUB-TUBES"], ["UGS", "UGS-US GALLONS"], ["UNT", "UNT-UNITS"], ["YDS", "YDS-YARDS"]]);
const field = value => String(value ?? "").trim();
const amount = paise => paise / 100;
const safeMinor = value => Number.isSafeInteger(value) && value >= 0;
const iso = str => /^\d{4}-\d{2}-\d{2}$/.test(str || "") && new Date(str + "T00:00:00Z").toJSON()?.slice(0, 10) === str;
const offlineDate = value => new Intl.DateTimeFormat("en-GB", { day:"2-digit", month:"short", year:"2-digit", timeZone:"UTC" }).format(new Date(value + "T00:00:00Z")).replaceAll(" ","-").replace("Sept", "Sep");
const state = code => /^\d\d$/.test(code) ? getIndianGstinState(code + "AAAAA0000A1Z0") : null;
const totals = row => [row.taxableMinor, row.igstMinor, row.cgstMinor, row.sgstMinor, row.cessMinor];
const plus = (left, right) => left.map((value, index) => {
  const sum = value + right[index];
  if (!Number.isSafeInteger(sum)) throw new Error("A GST section total exceeds the exact export precision limit.");
  return sum;
});
const zero = () => [0, 0, 0, 0, 0];

export function buildGstr1OfflineWorkbook({ gstin, from, to, rule, documents }) {
  const seller = parseIndianGstin(gstin);
  if (!seller.ok) throw new Error("Enter the selling registration’s GSTIN.");
  if (!iso(from) || !iso(to) || from.slice(0, 7) !== to.slice(0, 7) || !from.endsWith("-01") || new Date(new Date(to + "T00:00:00Z").valueOf() + 86400000).getUTCDate() !== 1)
    throw new Error("Choose one complete calendar month for this workbook.");
  if (!rule?.verified || !iso(rule.from) || !iso(rule.to) || from < rule.from || to > rule.to || !safeMinor(rule.b2clThresholdMinor) || !field(rule.source))
    throw new Error("An accountant must verify the effective B2C Large threshold and official source for this period.");
  const sheets = Object.fromEntries(Object.entries(headings).map(([sheet, header]) => [sheet, [[`GSTR-1 ${sheet}`], [], [], header]]));
  const errors = [];
  const evidence = [];
  const small = new Map();
  const hsn = new Map();
  const names = new Set();
  for (const source of documents || []) {
    const doc = { ...source, lines: (source.lines || []).map(line => ({ ...line, uqc:unitCodes.get(line.uqc) || line.uqc })) };
    const label = field(doc.number) || doc.id || "Unknown document";
    const errorLabel = doc.noteType && doc.id ? `${label} (${doc.id})` : label;
    const fail = message => errors.push(`${errorLabel}: ${message}`);
    const buyer = doc.buyerGstin ? parseIndianGstin(doc.buyerGstin) : null;
    const target = state(field(doc.pos));
    const type = doc.noteType || "";
    if (names.has(`${type}|${label}`)) { fail("duplicate document number in this return"); continue; }
    names.add(`${type}|${label}`);
    if (!/^[A-Za-z0-9/-]{1,16}$/.test(label) || !iso(doc.date) || doc.date < from || doc.date > to || !safeMinor(doc.totalMinor) || !doc.totalMinor) {
      fail("invalid number, date or total"); continue;
    }
    if (doc.currency !== "INR" || field(doc.sellerGstin).toUpperCase() !== seller.gstin || !doc.journalId || doc.journalTotalMinor !== doc.totalMinor) {
      fail("seller GSTIN, INR currency or posted ledger total does not match"); continue;
    }
    if ((buyer && !buyer.ok) || !target || (type && !["C","D"].includes(type)) || doc.specialSupply) {
      fail("confirm recipient GSTIN, place of supply and supply type; special supplies require their own portal section"); continue;
    }
    const inter = target.stateCode !== seller.stateCode;
    if (!doc.lines?.length || doc.lines.some(line =>
      !/^[0-9]{4,8}$/.test(field(line.hsn)) || !/^[A-Z]{3}-[A-Z ()]+$/.test(field(line.uqc)) ||
      !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.rate) || line.rate < 0 || line.rate > 100 ||
      !totals(line).every(safeMinor) || (inter ? line.cgstMinor || line.sgstMinor : line.igstMinor))) {
      fail("missing or invalid HSN/UQC, rate, quantity or component tax; check place of supply"); continue;
    }
    const sums = doc.lines.reduce((running, line) => plus(running, totals(line)), zero());
    if (sums.reduce((a, b) => a + b, 0) !== doc.totalMinor || sums.slice(1).reduce((a, b) => a + b, 0) !== doc.journalTaxMinor ||
      doc.savedComponents?.some((amount, index) => amount != null && amount !== sums[index+1])) {
      fail("line amounts do not reconcile to the posted invoice or tax ledger"); continue;
    }
    const large = inter && (type ? doc.originalInvoiceMinor : doc.totalMinor) > rule.b2clThresholdMinor;
    if (type && !buyer && !safeMinor(doc.originalInvoiceMinor)) { fail("unregistered note is missing the original invoice value"); continue; }
    const section = type ? (buyer ? "cdnr" : large ? "cdnur" : "b2cs") : buyer ? "b2b,sez,de" : large ? "b2cl" : "b2cs";
    const pos = `${target.stateCode}-${target.stateName}`;
    const sign = type === "C" ? -1 : 1;
    const rates = new Map();
    for (const line of doc.lines) {
      rates.set(line.rate, plus(rates.get(line.rate) || zero(), totals(line)));
      const sheet = buyer ? "hsn(b2b)" : "hsn(b2c)";
      const key = [sheet, line.hsn, line.uqc, line.rate].join("|");
      const previous = hsn.get(key) || { sheet, ...line, quantity: 0, sums: zero() };
      hsn.set(key, { ...previous, quantity: previous.quantity + sign * line.quantity,
        sums: plus(previous.sums, totals(line).map(value => sign * value)) });
    }
    const date = offlineDate(doc.date);
    let index = 0;
    for (const [rate, row] of rates) {
      const docValue = index++ ? "" : amount(doc.totalMinor);
      const [taxable, , , , cess] = row;
      switch (section) {
        case "b2b,sez,de": sheets[section].push([buyer.gstin, field(doc.buyerName), label, date, docValue, pos, "N", "", "Regular B2B", "", rate, amount(taxable), amount(cess)]); break;
        case "b2cl": sheets[section].push([label, date, docValue, pos, "", rate, amount(taxable), amount(cess), ""]); break;
        case "cdnr": sheets[section].push([buyer.gstin, field(doc.buyerName), label, date, type, pos, "N", "Regular B2B", docValue, "", rate, amount(taxable), amount(cess)]); break;
        case "cdnur": sheets[section].push(["B2CL", label, date, type, pos, docValue, "", rate, amount(taxable), amount(cess)]); break;
        default: {
          const key = `${pos}|${rate}`;
          const row = small.get(key) || ["OE", pos, "", rate, 0, 0, ""];
          [row[4],row[5]] = plus([row[4],row[5]],[sign * taxable,sign * cess]); small.set(key, row);
        }
      }
    }
    evidence.push({ documentId: doc.id, journalId: doc.journalId, section, number: label,
      amountMinor: doc.totalMinor, taxMinor: doc.journalTaxMinor, formula: "taxable + IGST + CGST + SGST + cess = posted document value" });
  }
  if (errors.length) throw new Error(errors.slice(0, 20).join("\n") + (errors.length > 20 ? `\n${errors.length - 20} additional document errors.` : ""));
  if (!evidence.length) throw new Error("No supported posted invoices or notes for this month.");
  for (const row of small.values()) sheets.b2cs.push(row.map((value, index) => [4, 5].includes(index) ? amount(value) : value));
  for (const row of hsn.values()) sheets[row.sheet].push([row.hsn, row.description, row.uqc, Number(row.quantity.toFixed(4)),
    amount(row.sums.reduce((a,b) => a+b,0)), row.rate, ...row.sums.map(amount)]);
  return { sheets, evidence, policy: { ...rule, gstin: seller.gstin, from, to } };
}

const xml = value => String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[&<>"']/g,
  char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;" })[char]);
const root = "http://schemas.openxmlformats.org";
const spreadsheet = root + "/spreadsheetml/2006/main";
const rel = root + "/officeDocument/2006/relationships";
const packageRel = root + "/package/2006/relationships";

export function encodeGstr1Workbook(sheets) {
  const tabs = Object.entries(sheets);
  const files = {
    "[Content_Types].xml": `<Types xmlns="${root}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${tabs.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<Relationships xmlns="${packageRel}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${spreadsheet}" xmlns:r="${rel}"><sheets>${tabs.map(([name], i) => `<sheet name="${xml(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageRel}">${tabs.map((_, i) => `<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")}</Relationships>`,
  };
  tabs.forEach(([, rows], i) => {
    const content = rows.map((row, r) => `<row r="${r+1}">${row.map((cell, c) => {
      const ref = String.fromCharCode(65+c) + (r+1);
      return typeof cell === "number" && Number.isFinite(cell) ? `<c r="${ref}"><v>${cell}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`;
    }).join("")}</row>`).join("");
    files[`xl/worksheets/sheet${i+1}.xml`] = `<worksheet xmlns="${spreadsheet}"><sheetData>${content}</sheetData></worksheet>`;
  });
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, content]) => [path, strToU8(content)])));
}
