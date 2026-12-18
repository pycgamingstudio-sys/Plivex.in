import { isValidIsoDate } from "../date-validation.js";

const normalizeHeader = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function parseRows(source) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(field.trim()); field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field.trim()); field = "";
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field.");
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

function parseAmount(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const negative = /^\(.*\)$/.test(raw);
  const unwrapped = negative ? raw.slice(1, -1) : raw;
  const cleaned = unwrapped.replace(/[₹$£€\s]/g, "");
  const groupedNumber = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,4})?$/;
  const signedNumber = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,4})?$/;
  if (!(negative ? groupedNumber.test(cleaned) : signedNumber.test(cleaned))) return null;
  const amount = Number(cleaned.replace(/,/g, ""));
  if (!Number.isFinite(amount)) return null;
  return negative ? -Math.abs(amount) : amount;
}

const DATE_FORMATS = {
  iso: "YYYY-MM-DD",
  dmy: "DD/MM/YYYY",
  mdy: "MM/DD/YYYY",
};

function normalizeStatementDate(value, dateFormat) {
  const raw = String(value ?? "").trim();
  if (isValidIsoDate(raw)) return raw;
  if (dateFormat === "iso") return null;
  const match = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(raw);
  if (!match) return null;
  const [, first, , second, year] = match;
  const [day, month] = dateFormat === "dmy" ? [first, second] : [second, first];
  const iso = year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
  return isValidIsoDate(iso) ? iso : null;
}

export function parseBankStatementImport(csvText, { dateFormat = "iso" } = {}) {
  if (!Object.hasOwn(DATE_FORMATS,dateFormat)) throw new Error("Select a supported CSV date format.");
  const rows = parseRows(String(csvText || "").replace(/^\uFEFF/, ""));
  if (rows.length > 5001) throw new Error("CSV cannot contain more than 5,000 transactions.");
  if (rows.length < 2) throw new Error("CSV must contain a header and at least one transaction.");
  const headers = rows[0].map(normalizeHeader);
  const find = (aliases) => headers.findIndex((header) => aliases.includes(header));
  const dateIndex = find(["date", "transactiondate", "valuedate"]);
  const descriptionIndex = find(["description", "narration", "details", "memo", "particulars", "remarks"]);
  const referenceIndex = find(["reference", "ref", "referencenumber", "transactionid", "utr", "utrreference"]);
  const amountIndex = find(["amount", "transactionamount", "amountinr"]);
  const debitIndex = find(["debit", "withdrawal", "moneyout", "debitamount"]);
  const creditIndex = find(["credit", "deposit", "moneyin", "creditamount"]);
  const directionIndex = find(["direction", "type", "drcr", "transactiontype"]);
  if (dateIndex < 0 || descriptionIndex < 0 || (amountIndex < 0 && debitIndex < 0 && creditIndex < 0)) {
    throw new Error("CSV needs Date, Description/Narration and Amount or Debit/Credit columns.");
  }
  const valid = [], errors = [], seenReferences = new Map(), seenFingerprints = new Map();
  rows.slice(1).forEach((cells, index) => {
    const sourceRow = index + 2;
    const rawRow = Object.fromEntries(headers.map((header, i) => [header || ("column_" + (i + 1)), cells[i] ?? ""]));
    const issue = (reason) => errors.push({ sourceRow, reason, rawRow });
    if (cells.length !== headers.length) { issue("Column count does not match the CSV header."); return; }
    const date = normalizeStatementDate(cells[dateIndex], dateFormat);
    const description = String(cells[descriptionIndex] || "").trim();
    const reference = referenceIndex >= 0 ? String(cells[referenceIndex] || "").trim() : "";
    if (!date) { issue("Date must be valid in " + DATE_FORMATS[dateFormat] + " format."); return; }
    if (!description) { issue("Description is required."); return; }
    let amount;
    let direction;
    if (amountIndex >= 0) {
      const signed = parseAmount(cells[amountIndex]);
      if (signed === null || signed === 0) { issue("Amount must be a valid non-zero number."); return; }
      amount = Math.abs(signed);
      const rawDirection = directionIndex >= 0 ? String(cells[directionIndex] || "").trim().toLowerCase() : "";
      if (/^(dr|debit|withdrawal|out)$/.test(rawDirection)) direction = "debit";
      else if (/^(cr|credit|deposit|in)$/.test(rawDirection)) direction = "credit";
      else if (!rawDirection) direction = signed < 0 ? "debit" : "credit";
      else { issue("Direction must be Debit/DR or Credit/CR."); return; }
      if (signed < 0 && direction === "credit") { issue("Signed amount conflicts with the Credit direction."); return; }
      if (signed > 0 && direction === "debit" && rawDirection === "") { issue("A positive amount cannot be inferred as a debit without a direction."); return; }
    } else {
      const debitRaw = debitIndex >= 0 ? String(cells[debitIndex] ?? "").trim() : "";
      const creditRaw = creditIndex >= 0 ? String(cells[creditIndex] ?? "").trim() : "";
      const debit = debitRaw ? parseAmount(debitRaw) : 0;
      const credit = creditRaw ? parseAmount(creditRaw) : 0;
      if (debit === null || credit === null || debit < 0 || credit < 0 || (debit > 0 && credit > 0)) {
        issue("Debit and Credit must be valid, non-negative, and only one may be positive."); return;
      }
      if (debit > 0) { amount = debit; direction = "debit"; }
      else if (credit > 0) { amount = credit; direction = "credit"; }
      else { issue("Each row needs a positive Debit or Credit amount."); return; }
    }
    if (reference) {
      const referenceKey = date + "|" + direction + "|" + amount.toFixed(4) + "|" + reference.toLowerCase();
      if (seenReferences.has(referenceKey)) {
        issue("Duplicate bank reference; first seen on row " + seenReferences.get(referenceKey) + "."); return;
      }
      seenReferences.set(referenceKey, sourceRow);
    }
    const normalizedDescription = description.toLowerCase().replace(/[^a-z0-9]/g, "");
    const fingerprint = [date, direction, amount.toFixed(4), normalizedDescription, reference.toLowerCase()].join("|");
    if (seenFingerprints.has(fingerprint)) {
      issue("Duplicate transaction fingerprint; first seen on row " + seenFingerprints.get(fingerprint) + "."); return;
    }
    seenFingerprints.set(fingerprint, sourceRow);
    valid.push({ date, description, reference: reference || null, amount, direction, sourceRow, rawRow });
  });
  const duplicateCount = errors.filter((row) => /duplicate/i.test(row.reason)).length;
  const summary = {
    accepted: valid.length,
    duplicate: duplicateCount,
    rejected: errors.length - duplicateCount,
    reviewRequired: valid.filter((row) => !row.reference).length,
  };
  const mapping = {
    date: dateIndex >= 0 ? rows[0][dateIndex] : null,
    description: descriptionIndex >= 0 ? rows[0][descriptionIndex] : null,
    reference: referenceIndex >= 0 ? rows[0][referenceIndex] : null,
    amount: amountIndex >= 0 ? rows[0][amountIndex] : null,
    debit: debitIndex >= 0 ? rows[0][debitIndex] : null,
    credit: creditIndex >= 0 ? rows[0][creditIndex] : null,
    direction: directionIndex >= 0 ? rows[0][directionIndex] : null,
  };
  return { rows: valid, errors, totalRows: rows.length - 1, summary, mapping };
}
