const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day),
    weekday: WEEKDAYS.indexOf(values.weekday), hour: Number(values.hour), minute: Number(values.minute) };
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
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) throw new Error("Invalid scheduled local time.");
  const current = zonedParts(now, timeZone);
  let target = { ...current, hour, minute };
  if (kind === "weekly") {
    const weekday = Number.isInteger(Number(metadata.weekday)) ? Number(metadata.weekday) : 1;
    if (weekday < 0 || weekday > 6) throw new Error("Invalid scheduled weekday.");
    target = addLocalDays(target, (weekday - current.weekday + 7) % 7);
    let candidate = toUtcFromZoned(target, timeZone);
    if (candidate.getTime() <= now.getTime()) candidate = toUtcFromZoned(addLocalDays(target, 7), timeZone);
    return candidate.toISOString();
  }
  if (kind === "monthly") {
    target.day = Math.max(1, Math.min(28, Number(metadata.dayOfMonth) || 1));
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
