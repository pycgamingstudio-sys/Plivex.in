import assert from "node:assert/strict";
import test from "node:test";
import { buildQrmpCalendar, qrmpCalendarCsv } from "../tax/gst-qrmp-calendar.js";

test("QRMP schedules the first two monthly obligations and the quarterly returns", () => {
  const result = buildQrmpCalendar("27AAACB1234C1Z5", "2026-10-01");
  assert.equal(result.ok, true);
  assert.equal(result.stateName, "Maharashtra");
  assert.equal(result.quarterEnd, "2026-12-31");
  assert.deepEqual(result.items.map(({ form, dueDate }) => [form, dueDate]), [
    ["IFF", "2026-11-13"], ["PMT-06", "2026-11-25"],
    ["IFF", "2026-12-13"], ["PMT-06", "2026-12-25"],
    ["GSTR-1", "2027-01-13"], ["GSTR-3B", "2027-01-22"],
  ]);
  const csv = qrmpCalendarCsv(result.items);
  assert.match(csv, /IFF,2026-10-01,2026-10-31,2026-11-13,Optional/);
  assert.match(csv, /PMT-06,2026-11-01,2026-11-30,2026-12-25,When payment is due/);
});

test("QRMP distinguishes the other state group and accepts leap-day period ends", () => {
  const result = buildQrmpCalendar("07AAACB1234C1Z5", "2028-01-01");
  assert.equal(result.stateName, "Delhi");
  assert.equal(result.items[2].periodEnd, "2028-02-29");
  assert.equal(result.items.at(-1).dueDate, "2028-04-24");
});

test("QRMP rejects missing registrations, unsupported territories and invalid quarter boundaries", () => {
  assert.equal(buildQrmpCalendar("", "2026-10-01").ok, false);
  assert.equal(buildQrmpCalendar("97AAACB1234C1Z5", "2026-10-01").ok, false);
  assert.equal(buildQrmpCalendar("27AAACB1234C1Z5", "2026-11-01").ok, false);
  assert.equal(buildQrmpCalendar("27AAACB1234C1Z5", "2020-10-01").ok, false);
});
