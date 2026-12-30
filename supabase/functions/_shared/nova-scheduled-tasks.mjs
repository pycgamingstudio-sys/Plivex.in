export function novaDateOnlyInTimezone(date = new Date(), timeZone = "UTC") {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date).reduce((values, part) => {
    if (part.type !== "literal") values[part.type] = part.value;
    return values;
  }, {});
  return String(parts.year) + "-" + String(parts.month).padStart(2, "0") + "-" + String(parts.day).padStart(2, "0");
}

const WEEKDAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const WRITE_INTENT = /\b(add|create|save|delete|update|modify|approve|pay|issue|transfer|receive|remove|record|send\s+payment)\b|जोड़ो|बनाओ|हटाओ|बदलें|भुगतान\s+करो/i;
const REPORT_INTENT = /\b(summary|report|show|list|overview|alert|alerts|how many|how much|kitne|kitna|batao|dikhao|samjhao|performance)\b|सारांश|रिपोर्ट|दिखाओ|बताओ/i;

export function classifyNovaScheduledPrompt(prompt = "") {
  const value = String(prompt || "").trim().toLowerCase();
  if (!value || WRITE_INTENT.test(value) || !REPORT_INTENT.test(value)) return null;
  if (/low[ -]?stock|stock alert|inventory alert|kam stock|कम स्टॉक/.test(value)) return "low_stock";
  if (/overdue invoice|past due invoice|late invoice|मियाद पार/.test(value)) return "overdue_invoices";
  if (/pending invoice|outstanding invoice|baki invoice|बकाया इनवॉइस/.test(value)) return "pending_invoices";
  if (/expense|expenses|kharcha|spending|खर्च/.test(value)) return "expenses";
  if (/sales|revenue|bikri|विक्रय|बिक्री/.test(value)) return "sales";
  if (/business overview|business summary|overall summary|daily summary|workspace overview/.test(value)) return "overview";
  return null;
}

function zonedParts(date, timeZone) {
  const values = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).reduce((acc, part) => {
    if (part.type !== "literal") acc[part.type] = part.value;
    return acc;
  }, {});
  return {
    year: Number(values.year), month: Number(values.month), day: Number(values.day),
    weekday: WEEKDAYS.indexOf(values.weekday), hour: Number(values.hour), minute: Number(values.minute),
  };
}

function toUtcFromZoned(parts, timeZone) {
  const desired = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
  let candidate = desired;
  for (let index = 0; index < 4; index += 1) {
    const actualParts = zonedParts(new Date(candidate), timeZone);
    const actual = Date.UTC(actualParts.year, actualParts.month - 1, actualParts.day, actualParts.hour, actualParts.minute, 0, 0);
    const delta = desired - actual;
    if (!delta) break;
    candidate += delta;
  }
  return new Date(candidate);
}

function addLocalDays(parts, count) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + count));
  return { ...parts, year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

export function nextNovaRunAt(task, now = new Date()) {
  const kind = task?.schedule_kind || task?.scheduleKind || "daily";
  if (kind === "once") return null;
  const timeZone = task?.timezone || "UTC";
  const metadata = task?.metadata || {};
  const [hour, minute] = String(metadata.localTime || "09:00").split(":").map(Number);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error("Invalid scheduled local time.");
  }
  const current = zonedParts(now, timeZone);
  let target = { ...current, hour, minute };
  if (kind === "weekly") {
    const weekday = Number.isInteger(Number(metadata.weekday)) ? Number(metadata.weekday) : 1;
    if (weekday < 0 || weekday > 6) throw new Error("Invalid scheduled weekday.");
    let days = (weekday - current.weekday + 7) % 7;
    target = addLocalDays(target, days);
    let candidate = toUtcFromZoned(target, timeZone);
    if (candidate.getTime() <= now.getTime()) {
      target = addLocalDays(target, 7);
      candidate = toUtcFromZoned(target, timeZone);
    }
    return candidate.toISOString();
  }
  if (kind === "monthly") {
    const dayOfMonth = Math.max(1, Math.min(28, Number(metadata.dayOfMonth) || 1));
    target.day = dayOfMonth;
    let candidate = toUtcFromZoned(target, timeZone);
    if (candidate.getTime() <= now.getTime()) {
      const nextMonth = new Date(Date.UTC(current.year, current.month, 1));
      target = { ...target, year: nextMonth.getUTCFullYear(), month: nextMonth.getUTCMonth() + 1 };
      candidate = toUtcFromZoned(target, timeZone);
    }
    return candidate.toISOString();
  }
  let candidate = toUtcFromZoned(target, timeZone);
  if (candidate.getTime() <= now.getTime()) candidate = toUtcFromZoned(addLocalDays(target, 1), timeZone);
  return candidate.toISOString();
}

function totalsByCurrency(rows, amountKey) {
  const totals = {};
  for (const row of rows || []) {
    const currency = String(row.currency_code || row.currency || "").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency) || row[amountKey] == null || String(row[amountKey]).trim()==="") {
      totals.unknown=1;
      continue;
    }
    const amount = Number(row[amountKey]);
    if (!Number.isFinite(amount)) totals.unknown=1;
    if (Number.isFinite(amount)) totals[currency] = (totals[currency] || 0) + amount;
  }
  return totals;
}

function formatTotals(totals) {
  const entries = Object.entries(totals);
  if (!entries.length) return "No matching records were found.";
  return entries.map(([currency, amount]) => {
    if (currency==="unknown") return "Some amounts omitted: missing currency or amount.";
    try { return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
    catch { return amount.toFixed(2) + " " + currency; }
  }).join(" · ");
}

function isValidDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetweenDates(later, earlier) {
  if (!isValidDateOnly(later) || !isValidDateOnly(earlier)) return null;
  return Math.floor((Date.parse(later + "T00:00:00.000Z") - Date.parse(earlier + "T00:00:00.000Z")) / 86400000);
}

export function buildNovaScheduledReport(mode, data = {}) {
  const statusOf = row => String(row.status || "").trim().toLowerCase().replace(/[\s-]+/g,"_");
  const issued = row => !row.is_draft && !["draft","cancelled","canceled","void","written_off"].includes(statusOf(row));
  const open = row => issued(row) && !!statusOf(row) && statusOf(row)!=="paid";
  const low = row => row.low_stock === true || (row.low_stock!==false && row.quantity!=null &&
    Number(row.low_stock??5)>0 && Number(row.quantity)<=Number(row.low_stock??5));
  const invoices = (data.invoices || []).filter(issued);
  const expenses = (data.expenses || []).filter(issued);
  const stock = data.stock || [];
  if (mode === "sales") {
    const rows = invoices.filter((row) => !row.is_draft);
    return { title: "Sales summary", text: "Last 7 days · invoices: " + rows.length + "\nTotal invoiced: " + formatTotals(totalsByCurrency(rows, "total")) };
  }
  if (mode === "overdue_invoices") {
    const asOfDate = data.asOfDate || new Date().toISOString().slice(0, 10);
    const rows = invoices.filter((row) => {
      return open(row) && daysBetweenDates(asOfDate, row.due_date) > 0;
    }).map((row) => ({
      number: String(row.number || "Unnumbered invoice"),
      dueDate: row.due_date,
      daysOverdue: daysBetweenDates(asOfDate, row.due_date),
    })).sort((a, b) => b.daysOverdue - a.daysOverdue);
    const oldest = rows[0]?.daysOverdue || 0;
    const list = rows.slice(0, 20).map((row) => row.number + " · due " + row.dueDate + " · " + row.daysOverdue + " days late");
    return {
      title: "Overdue invoices",
      text: "Overdue invoices: " + rows.length
        + "\nAging · 1–7 days: " + rows.filter((row) => row.daysOverdue <= 7).length
        + " · 8–30 days: " + rows.filter((row) => row.daysOverdue >= 8 && row.daysOverdue <= 30).length
        + " · over 30 days: " + rows.filter((row) => row.daysOverdue > 30).length
        + "\nOldest overdue: " + oldest + " days"
        + (list.length ? "\n" + list.join("\n") : "\nNo overdue invoices in the available snapshot.")
        + "\nAmounts are omitted because invoice totals are not reconciled outstanding balances.",
      overdue_count: rows.length,
    };
  }
  if (mode === "pending_invoices") {
    const rows = invoices.filter(open);
    return { title: "Pending invoices", text: "Pending invoices: " + rows.length + "\nInvoice face values (before partial payments): " + formatTotals(totalsByCurrency(rows, "total")) };
  }
  if (mode === "expenses") {
    return { title: "Expense summary", text: "Last 7 days · expense records: " + expenses.length + "\nRecorded expenses: " + formatTotals(totalsByCurrency(expenses, "amount")) };
  }
  if (mode === "low_stock") {
    const rows = stock.filter(low);
    return { title: "Low-stock report", text: rows.length ? "Low-stock items: " + rows.length + "\n" + rows.slice(0, 20).map((row) => row.name + ": " + row.quantity + " " + (row.unit || "units")).join("\n") : "No low-stock items were identified in the available stock snapshot." };
  }
  if (mode === "overview") {
    const sales = invoices.filter((row) => !row.is_draft);
    const pending = sales.filter(open);
    return { title: "Business overview", text: "Last 7 days · invoices: " + sales.length + "\nInvoiced: " + formatTotals(totalsByCurrency(sales, "total")) + "\nPending invoices in this 7-day invoice window: " + pending.length + "\nExpenses: " + expenses.length + " records · " + formatTotals(totalsByCurrency(expenses, "amount")) + "\nLow-stock items: " + stock.filter(low).length };
  }
  return null;
}
