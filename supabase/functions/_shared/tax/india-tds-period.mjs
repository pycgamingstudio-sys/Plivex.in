export const TDS_ACT_TRANSITION = "2026-04-01";

const legacySections = new Set([
  "192", "192A", "194", "194A", "194C", "194D", "194H", "194I",
  "194J", "194N", "194Q", "194R", "194S", "194T", "195", "196D",
]);
const legacyForms = new Set(["24Q", "26Q", "27Q"]);
const currentForms = new Set(["138", "140", "141", "144"]);
const currentSections = new Set(["392", "393(1)", "393(2)", "393(3)"]);

export function tdsReportingPeriod(date) {
  const [year, month] = date.split("-").map(Number);
  const start = month >= 4 ? year : year - 1;
  const quarter = "Q" + (Math.floor(((month + 8) % 12) / 3) + 1);
  return { financial_year: start + "-" + String((start + 1) % 100).padStart(2, "0"), quarter };
}

export function tdsFilingDetails({ deductionDate, creditDate, paymentDate, section, form, reference }) {
  const events = [creditDate, paymentDate].filter(Boolean).sort();
  const salary = section === "192" || section === "392";
  // Salary withholding follows the payment date. Vendor payments generally use
  // the earlier credit or payment date.
  const eventDate = salary ? (paymentDate ?? deductionDate) : (events[0] ?? deductionDate);
  const isCurrentAct = eventDate >= TDS_ACT_TRANSITION;
  if (isCurrentAct) {
    if ((salary ? !paymentDate : !events.length) || !currentSections.has(section) || !currentForms.has(form) ||
        (section === "392") !== (form === "138") ||
        (section === "393(1)" && form === "144") ||
        (section === "393(2)" && form === "140") ||
        (section === "393(3)" && form === "141") ||
        (section !== "392" && !/^\d{1,2}(?:\([IVXLCDM]{1,6}\))?$/.test(reference))) {
      return null;
    }
  } else if (!legacySections.has(section) || (form && (!legacyForms.has(form) || salary !== (form === "24Q")))) {
    return null;
  }
  return {
    period: tdsReportingPeriod(eventDate),
    statement_form: form || null,
    section_reference: isCurrentAct && section !== "392" ? reference : null,
  };
}

function csvCell(value) {
  const text = String(value ?? "");
  // Quoting alone does not prevent a spreadsheet from interpreting formulas.
  const escaped = /^[\s\uFEFF]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + escaped.replaceAll('"', '""') + '"';
}

const exportColumns = [
  "financial_year", "quarter", "statement_form", "section_code", "section_reference",
  "deductee_name", "deductee_pan", "source_type", "source_reference", "credit_date",
  "payment_date", "deduction_date", "gross_amount_minor", "tds_rate_bps",
  "tds_amount_minor", "net_amount_minor", "challan_number", "challan_date", "bsr_code", "status",
];

export function tdsReviewCsv(entries) {
  return [exportColumns, ...entries.map(entry => exportColumns.map(column => entry[column]))]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
}
