const GSTR1_COLUMNS = [
  "recipient_gstin", "recipient_name", "invoice_number", "invoice_date", "supply_type",
  "invoice_value", "taxable_value", "cgst", "sgst", "igst", "currency",
];

function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function gstReviewCsv(columns, rows) {
  return [columns, ...rows.map(row => columns.map(key => row[key]))]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
}

export function gstr1ReviewCsv(snapshot) {
  return gstReviewCsv(GSTR1_COLUMNS, snapshot?.invoices ?? []);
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

const GST_HEADS = ["igst", "cgst", "sgst"];
const gstDecimal = (units) => {
  const text = units.toString().padStart(5, "0");
  return `${text.slice(0, -4)}.${text.slice(-4)}`;
};

// CBIC Circular 98/17/2019-GST and GST Portal's GSTR-3B payment guidance.
// This preview applies matched period credit to ordinary outward tax only.
export function estimateGstr3bCreditUse(outputTax, eligibleItc) {
  const toHeads = (amounts) => Object.fromEntries(GST_HEADS.map(head => {
    const amount = amounts?.[head];
    const unsafeNumber = typeof amount === "number" && Math.abs(amount) > Number.MAX_SAFE_INTEGER / 10000;
    return [head, unsafeNumber ? null : decimalUnits(amount)];
  }));
  const due = toHeads(outputTax);
  const credit = toHeads(eligibleItc);
  if ([...Object.values(due), ...Object.values(credit)].some(value => value === null || value < 0n)) return null;

  const allocations = [];
  const useCredit = (from, to, limit = due[to]) => {
    const amount = [credit[from], due[to], limit].reduce((smallest, value) => value < smallest ? value : smallest);
    if (amount === 0n) return;
    credit[from] -= amount;
    due[to] -= amount;
    allocations.push({ credit_head: from, liability_head: to, amount: gstDecimal(amount) });
  };

  useCredit("igst", "igst");
  // Prefer the local-head shortfall to avoid leaving cash due alongside unused local credit.
  useCredit("igst", "cgst", due.cgst > credit.cgst ? due.cgst - credit.cgst : 0n);
  useCredit("igst", "sgst", due.sgst > credit.sgst ? due.sgst - credit.sgst : 0n);
  useCredit("igst", "cgst");
  useCredit("igst", "sgst");
  if (credit.igst === 0n) {
    useCredit("cgst", "cgst");
    useCredit("sgst", "sgst");
    useCredit("cgst", "igst");
    useCredit("sgst", "igst");
  }
  const serialize = (heads) => Object.fromEntries(GST_HEADS.map(head => [head, gstDecimal(heads[head])]));
  return { allocations, remaining_output_tax: serialize(due), unused_matched_itc: serialize(credit) };
}
