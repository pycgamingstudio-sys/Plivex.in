const GSTR1_COLUMNS = [
  "recipient_gstin", "recipient_name", "invoice_number", "invoice_date", "supply_type",
  "invoice_value", "taxable_value", "cgst", "sgst", "igst", "currency",
];

function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function gstr1ReviewCsv(snapshot) {
  return [GSTR1_COLUMNS, ...(snapshot?.invoices ?? []).map(row => GSTR1_COLUMNS.map(key => row[key]))]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
}

function decimalUnits(value) {
  const raw = String(value ?? "").trim();
  if (!/^-?\d{1,14}(?:\.\d{1,4})?$/.test(raw)) return null;
  const [whole, fractional = ""] = raw.replace(/^-/, "").split(".");
  const scaled = BigInt(whole + fractional.padEnd(4, "0"));
  return raw.startsWith("-") ? -scaled : scaled;
}

export function gstReviewDifference(plivex, portal) {
  const a = decimalUnits(plivex);
  const b = decimalUnits(portal);
  if (a === null || b === null) return null;
  const difference = a - b;
  const text = (difference < 0n ? -difference : difference).toString().padStart(5, "0");
  return (difference < 0n ? "-" : "") + text.slice(0, -4) + "." + text.slice(-4);
}
