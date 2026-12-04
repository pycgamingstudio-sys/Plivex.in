import { isValidIsoDate } from "./date-validation.js";

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const AMOUNT_PATTERN = /^\d{1,14}(?:\.\d{1,4})?$/;

export function parseGstr2bCsv(text, periodStart, periodEnd) {
  if (typeof text !== "string" || text.length === 0 || text.length > 5 * 1024 * 1024) {
    throw new Error("GSTR-2B CSV must be a non-empty file up to 5 MB.");
  }
  if (!isValidIsoDate(periodStart) || !isValidIsoDate(periodEnd) || periodEnd < periodStart) {
    throw new Error("Choose a valid GSTR-2B period before importing.");
  }

  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (ch === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (quoted) throw new Error("GSTR-2B CSV contains an unterminated quoted field.");
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  if (rows.length < 2) throw new Error("GSTR-2B CSV needs a header and at least one row.");
  if (rows.length > 5001) throw new Error("GSTR-2B CSV cannot contain more than 5,000 data rows.");

  const headers = rows.shift().map((value) => value.trim().toLowerCase().replaceAll(" ", "_"));
  const required = ["supplier_gstin", "invoice_number", "invoice_date", "taxable_value", "cgst", "sgst", "igst"];
  if (new Set(headers).size !== headers.length || required.some((key) => !headers.includes(key))) {
    throw new Error("CSV must contain unique required columns: " + required.join(", "));
  }
  const column = (values, key) => String(values[headers.indexOf(key)] ?? "").trim();
  const parsed = rows.map((values, index) => {
    if (values.length !== headers.length) {
      throw new Error("GSTR-2B row " + (index + 2) + " has an unexpected number of columns.");
    }
    const supplierGstin = column(values, "supplier_gstin").toUpperCase();
    const invoiceNumber = column(values, "invoice_number");
    const invoiceDate = column(values, "invoice_date");
    if (!GSTIN_PATTERN.test(supplierGstin)) {
      throw new Error("GSTR-2B row " + (index + 2) + " has an invalid supplier GSTIN.");
    }
    if (!invoiceNumber || invoiceNumber.length > 100) {
      throw new Error("GSTR-2B row " + (index + 2) + " has an invalid invoice number.");
    }
    if (!isValidIsoDate(invoiceDate) || invoiceDate < periodStart || invoiceDate > periodEnd) {
      throw new Error("GSTR-2B row " + (index + 2) + " has an invalid date or is outside the selected period.");
    }
    const amounts = {};
    for (const key of ["taxable_value", "cgst", "sgst", "igst"]) {
      const raw = column(values, key) || (key === "taxable_value" ? "" : "0");
      const value = Number(raw);
      if (!AMOUNT_PATTERN.test(raw) || !Number.isFinite(value) || value < 0) {
        throw new Error("GSTR-2B row " + (index + 2) + " has an invalid " + key + ".");
      }
      // Keep the original decimal text; converting large GST amounts to Number loses paise precision.
      amounts[key] = raw;
    }
    return {
      supplier_gstin: supplierGstin,
      invoice_number: invoiceNumber,
      invoice_date: invoiceDate,
      ...amounts,
    };
  });
  rejectDuplicateInvoices(parsed);
  return parsed;
}

const portalMonth = (date) => date.slice(5, 7) + date.slice(0, 4);
const gstAmountFields = {
  taxable_value: ["txval"],
  cgst: ["cgst", "camt"],
  sgst: ["sgst", "samt"],
  igst: ["igst", "iamt"],
  cess: ["cess", "csamt"],
};

function rejectDuplicateInvoices(rows) {
  const firstRows = new Map();
  rows.forEach((row, index) => {
    const key = JSON.stringify([row.supplier_gstin, row.invoice_number, row.invoice_date]);
    const rowNumber = index + 2;
    if (firstRows.has(key)) {
      throw new Error(`GSTR-2B row ${rowNumber} duplicates the supplier invoice on row ${firstRows.get(key)}.`);
    }
    firstRows.set(key, rowNumber);
  });
}

function amountUnits(value) {
  const raw = String(value);
  if (!AMOUNT_PATTERN.test(raw) ||
      (typeof value === "number" && Math.abs(value) > Number.MAX_SAFE_INTEGER / 10_000)) {
    throw new Error("GSTR-2B JSON contains an invalid or imprecise amount.");
  }
  const [whole, fractional = ""] = raw.split(".");
  return BigInt(whole + fractional.padEnd(4, "0"));
}

function invoiceAmounts(invoice) {
  const items = invoice.items?.items ?? invoice.items ?? [invoice];
  if (!Array.isArray(items) || items.length === 0) throw new Error("GSTR-2B invoice has no amounts.");
  return Object.fromEntries(Object.entries(gstAmountFields).map(([key, aliases]) => {
    const units = items.reduce((sum, item) => {
      const field = aliases.find(alias => item?.[alias] !== undefined);
      if (!field && key === "taxable_value") throw new Error("GSTR-2B invoice is missing taxable value.");
      return sum + (field ? amountUnits(item[field]) : 0n);
    }, 0n);
    const raw = units.toString().padStart(5, "0");
    const decimal = raw.slice(0, -4) + "." + raw.slice(-4);
    if (!AMOUNT_PATTERN.test(decimal)) throw new Error("GSTR-2B invoice total exceeds the supported range.");
    return [key, decimal];
  }));
}

// The reconciliation ledger accepts regular B2B invoices. Retain a count of
// all sections/flags needing a separate review without claiming their credit.
export function parseGstr2bPortalJson(text, periodStart, periodEnd) {
  if (typeof text !== "string" || !text.length || text.length > 5 * 1024 * 1024) {
    throw new Error("GSTR-2B JSON must be a non-empty file up to 5 MB.");
  }
  if (!isValidIsoDate(periodStart) || !isValidIsoDate(periodEnd) || periodEnd < periodStart) {
    throw new Error("Choose a valid GSTR-2B period before importing.");
  }
  let envelope;
  try { envelope = JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch { throw new Error("GSTR-2B file contains invalid JSON."); }
  const data = envelope?.data ?? envelope;
  const recipient = String(data?.gstin ?? envelope?.gstin ?? "").toUpperCase();
  const period = String(data?.rtnprd ?? data?.fp ?? envelope?.rtnprd ?? envelope?.fp ?? "");
  const sections = data?.docdata;
  if (!GSTIN_PATTERN.test(recipient) || !sections || typeof sections !== "object" || Array.isArray(sections)) {
    throw new Error("Use the GSTR-2B document JSON downloaded from the GST Portal.");
  }
  if (period !== portalMonth(periodEnd)) throw new Error("Select the reporting period that ends in the GSTR-2B file month.");
  const suppliers = sections.b2b?.items ?? sections.b2b;
  if (suppliers != null && !Array.isArray(suppliers)) throw new Error("GSTR-2B B2B section is invalid.");

  const excludedSections = Object.keys(sections).filter(key => key !== "b2b" &&
    sections[key] != null && (!Array.isArray(sections[key]) || sections[key].length > 0));
  const rows = [];
  let excludedInvoices = 0;
  let invoiceCount = 0;
  for (const supplier of suppliers ?? []) {
    const gstin = String(supplier?.ctin ?? "").toUpperCase();
    const invoices = supplier?.inv?.items ?? supplier?.inv;
    if (!GSTIN_PATTERN.test(gstin) || !Array.isArray(invoices)) {
      throw new Error("GSTR-2B contains invalid supplier invoice details.");
    }
    for (const invoice of invoices) {
      invoiceCount += 1;
      if (invoiceCount > 5000) throw new Error("GSTR-2B cannot contain more than 5,000 B2B invoices.");
      const normalizedDate = String(invoice?.dt ?? "").replace(/^(\d{2})-(\d{2})-(\d{4})$/, "$3-$2-$1");
      const number = String(invoice?.inum ?? "").trim();
      if (!number || number.length > 100 || !isValidIsoDate(normalizedDate) || normalizedDate > periodEnd) {
        throw new Error("GSTR-2B contains an invalid invoice number or date.");
      }
      if (invoice.itcavl !== "Y" || invoice.rev !== "N" ||
          ["R", "REJECTED", "P", "PENDING"].includes(String(invoice.imsStatus ?? "").toUpperCase())) {
        excludedInvoices += 1;
        continue;
      }
      const { cess, ...amounts } = invoiceAmounts(invoice);
      if (cess !== "0.0000") {
        excludedInvoices += 1;
        continue;
      }
      rows.push({
        supplier_gstin: gstin,
        invoice_number: number,
        invoice_date: normalizedDate,
        recipient_gstin: recipient,
        portal_period: period,
        ...amounts,
      });
    }
  }
  rejectDuplicateInvoices(rows);
  return { rows, excludedInvoices, excludedSections };
}
