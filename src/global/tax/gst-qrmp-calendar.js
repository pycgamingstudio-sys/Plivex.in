import { parseIndianGstin } from "./gstin.js";

const group22 = new Set(["22", "23", "24", "25", "26", "27", "28", "29", "30", "31", "32", "33", "34", "35", "36", "37"]);
const group24 = new Set(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "38"]);
const isoDate = (year, month, day) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

export function buildQrmpCalendar(gstin, quarterStart) {
  const registration = parseIndianGstin(gstin);
  if (!registration.ok) return registration;
  const gstr3bDay = group22.has(registration.stateCode) ? 22 : group24.has(registration.stateCode) ? 24 : null;
  if (gstr3bDay === null) return { ok: false, message: "Check the GSTR-3B deadline for this GSTIN on the GST Portal." };

  const period = /^(20[2-9]\d)-(01|04|07|10)-01$/.exec(quarterStart ?? "");
  if (!period || quarterStart < "2021-01-01") {
    return { ok: false, message: "Choose the first day of a QRMP quarter (January, April, July or October)." };
  }

  const year = Number(period[1]);
  const month = Number(period[2]) - 1;
  const quarterEnd = isoDate(year, month + 3, 0);
  const items = [];
  for (const offset of [0, 1]) {
    const start = isoDate(year, month + offset, 1);
    const end = isoDate(year, month + offset + 1, 0);
    items.push(
      { form: "IFF", periodStart: start, periodEnd: end, dueDate: isoDate(year, month + offset + 1, 13), requirement: "Optional" },
      { form: "PMT-06", periodStart: start, periodEnd: end, dueDate: isoDate(year, month + offset + 1, 25), requirement: "When payment is due" },
    );
  }
  items.push(
    { form: "GSTR-1", periodStart: quarterStart, periodEnd: quarterEnd, dueDate: isoDate(year, month + 3, 13), requirement: "Quarterly return" },
    { form: "GSTR-3B", periodStart: quarterStart, periodEnd: quarterEnd, dueDate: isoDate(year, month + 3, gstr3bDay), requirement: "Quarterly return" },
  );
  return { ok: true, stateName: registration.stateName, quarterStart, quarterEnd, items };
}

export function qrmpCalendarCsv(items) {
  const rows = items.map(({ form, periodStart, periodEnd, dueDate, requirement }) => [
    form, periodStart, periodEnd, dueDate, requirement,
  ]);
  return [["Form", "Period start", "Period end", "Standard due date", "Requirement"], ...rows]
    .map(row => row.join(",")).join("\r\n");
}
