import { isValidIsoDate } from "./date-validation.js";
import { gstReviewCsv } from "./tax/gst-return-review.js";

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

const manualSections = {
  b2ba: "Amended supplier invoice", cdnr: "Credit or debit note", cdnra: "Amended credit or debit note",
  isd: "Input Service Distributor", isda: "Amended Input Service Distributor",
  impg: "Import of goods", impga: "Amended import of goods",
  impgsez: "SEZ import", impgseza: "Amended SEZ import",
  ecom: "E-commerce operator", ecoma: "Amended e-commerce operator",
};
const reviewColumns = ["recipient_gstin", "portal_period", "section", "supplier_gstin", "document_number", "document_date", "reason"];

export function gstr2bExceptionCsv({ recipient, period, reviewRows }) {
  return gstReviewCsv(reviewColumns, reviewRows.map(row => ({ recipient_gstin: recipient, portal_period: period, ...row })));
}

function addSpecialSection(rows, section, entry, inheritedGstin = "", depth = 0) {
  if (depth > 6 || !entry || typeof entry !== "object") return;
  if (Array.isArray(entry)) {
    for (const item of entry) addSpecialSection(rows, section, item, inheritedGstin, depth + 1);
    return;
  }
  const candidate = String(entry.ctin ?? entry.gstin ?? inheritedGstin).toUpperCase();
  const supplierGstin = GSTIN_PATTERN.test(candidate) ? candidate : "";
  const number = String(entry.inum ?? entry.ntnum ?? entry.docNum ?? entry.boeNum ?? "").trim().slice(0, 100);
  if (number) {
    const date = String(entry.dt ?? entry.ntdt ?? entry.docDt ?? entry.boeDt ?? "")
      .replace(/^(\d{2})-(\d{2})-(\d{4})$/, "$3-$2-$1");
    if (rows.length >= 5000) throw new Error("GSTR-2B has more than 5,000 manual review entries.");
    rows.push({ section, supplier_gstin: supplierGstin, document_number: number,
      document_date: isValidIsoDate(date) ? date : "", reason: manualSections[section] });
    return;
  }
  for (const key of ["items", "inv", "nt", "docs"]) {
    if (entry[key]) addSpecialSection(rows, section, entry[key], supplierGstin, depth + 1);
  }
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
  const reviewRows = [];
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
      const imsStatus = String(invoice.imsStatus ?? "").toUpperCase();
      const reasons = [
        invoice.itcavl !== "Y" && "ITC unavailable or unconfirmed",
        invoice.rev !== "N" && "Reverse charge or unconfirmed treatment",
        ["R", "REJECTED", "P", "PENDING"].includes(imsStatus) && "IMS pending or rejected",
      ].filter(Boolean);
      const totals = reasons.length ? null : invoiceAmounts(invoice);
      if (totals && totals.cess !== "0.0000") reasons.push("Cess needs review");
      if (reasons.length) {
        excludedInvoices += 1;
        reviewRows.push({ section: "b2b", supplier_gstin: gstin, document_number: number,
          document_date: normalizedDate, reason: reasons.join("; ") });
        continue;
      }
      const { cess: _cess, ...amounts } = totals;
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
  for (const section of excludedSections) {
    const before = reviewRows.length;
    if (Object.hasOwn(manualSections, section)) addSpecialSection(reviewRows, section, sections[section]);
    if (reviewRows.length === before) {
      if (reviewRows.length >= 5000) throw new Error("GSTR-2B has more than 5,000 manual review entries.");
      reviewRows.push({ section, reason: manualSections[section] ?? "Review this section on the GST Portal" });
    }
  }
  return { rows, excludedInvoices, excludedSections, reviewRows, recipient, period };
}
