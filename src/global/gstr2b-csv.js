const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const AMOUNT_PATTERN = /^\d{1,14}(?:\.\d{1,4})?$/;

function validIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function parseGstr2bCsv(text, periodStart, periodEnd) {
  if (typeof text !== "string" || text.length === 0 || text.length > 5 * 1024 * 1024) {
    throw new Error("GSTR-2B CSV must be a non-empty file up to 5 MB.");
  }
  if (!validIsoDate(periodStart) || !validIsoDate(periodEnd) || periodEnd < periodStart) {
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
  const firstInvoiceRows = new Map();
  return rows.map((values, index) => {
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
    if (!validIsoDate(invoiceDate) || invoiceDate < periodStart || invoiceDate > periodEnd) {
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
    const invoiceKey = JSON.stringify([supplierGstin, invoiceNumber, invoiceDate]);
    const rowNumber = index + 2;
    const firstRow = firstInvoiceRows.get(invoiceKey);
    if (firstRow !== undefined) {
      throw new Error(`GSTR-2B row ${rowNumber} duplicates the supplier invoice on row ${firstRow}.`);
    }
    firstInvoiceRows.set(invoiceKey, rowNumber);
    return {
      supplier_gstin: supplierGstin,
      invoice_number: invoiceNumber,
      invoice_date: invoiceDate,
      ...amounts,
    };
  });
}
