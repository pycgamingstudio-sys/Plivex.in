import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaScheduledReport, classifyNovaScheduledPrompt, nextNovaRunAt, novaDateOnlyInTimezone } from "./nova-scheduled-tasks.mjs";
import { buildNovaScheduledReport as buildRunnerReport, classifyNovaScheduledPrompt as classifyRunnerPrompt } from "../nova-scheduled-runner/nova-scheduled-tasks.mjs";

test("only explicit read-only report prompts are auto-classified", () => {
  assert.equal(classifyNovaScheduledPrompt("Show me yesterday's sales summary"), "sales");
  assert.equal(classifyNovaScheduledPrompt("Pending invoices report"), "pending_invoices");
  assert.equal(classifyNovaScheduledPrompt("Overdue invoices report"), "overdue_invoices");
  assert.equal(classifyRunnerPrompt("Overdue invoices report"), "overdue_invoices");
  assert.equal(classifyNovaScheduledPrompt("Low stock alerts"), "low_stock");
  assert.equal(classifyNovaScheduledPrompt("Add expense for Yash"), null);
  assert.equal(classifyNovaScheduledPrompt("Create an invoice and show sales"), null);
  assert.equal(classifyNovaScheduledPrompt("Remind me to call the supplier"), null);
});

test("daily schedule resolves in the requested timezone and advances after its local time", () => {
  const task = { schedule_kind: "daily", timezone: "Asia/Kolkata", metadata: { localTime: "09:00" } };
  const before = new Date("2026-11-30T02:00:00.000Z");
  const next = new Date(nextNovaRunAt(task, before));
  assert.equal(next.toISOString(), "2026-11-30T03:30:00.000Z");
  const after = new Date("2026-11-30T04:00:00.000Z");
  const nextAfter = new Date(nextNovaRunAt(task, after));
  assert.equal(nextAfter.toISOString(), "2026-12-01T03:30:00.000Z");
});

test("weekly and monthly schedules move forward when today's run has passed", () => {
  const weekly = nextNovaRunAt({ schedule_kind: "weekly", timezone: "UTC", metadata: { localTime: "08:00", weekday: 1 } }, new Date("2026-11-30T09:00:00Z"));
  assert.equal(weekly, "2026-12-07T08:00:00.000Z");
  const monthly = nextNovaRunAt({ schedule_kind: "monthly", timezone: "UTC", metadata: { localTime: "08:00", dayOfMonth: 1 } }, new Date("2026-11-30T09:00:00Z"));
  assert.equal(monthly, "2026-12-01T08:00:00.000Z");
});

test("scheduled report summaries clearly separate counts and totals", () => {
  const report = buildNovaScheduledReport("pending_invoices", { invoices: [
    { is_draft: false, status: "Pending", total: 120, currency: "INR" },
    { is_draft: false, status: "Paid", total: 80, currency: "INR" },
    { is_draft: true, status: "Pending", total: 40, currency: "INR" },
  ] });
  assert.match(report.text, /Pending invoices: 1/);
  assert.match(report.text, /₹120/);
});

test("overdue invoice reports use due-date aging and exclude paid, draft, and invalid-date rows", () => {
  const invoices = [
    { number: "INV-1", status: "sent", due_date: "2026-12-08", is_draft: false, total: 100, currency: "INR" },
    { number: "INV-2", status: "pending", due_date: "2026-11-10", is_draft: false, total: 200, currency: "USD" },
    { number: "INV-3", status: "pending", due_date: "2026-10-01", is_draft: false, total: 300, currency: "EUR" },
    { number: "INV-4", status: "paid", due_date: "2026-10-01", is_draft: false, total: 400, currency: "INR" },
    { number: "INV-5", status: "pending", due_date: "2026-10-01", is_draft: true, total: 500, currency: "INR" },
    { number: "INV-6", status: "pending", due_date: "2026-02-30", is_draft: false, total: 600, currency: "INR" },
  ];
  const report = buildNovaScheduledReport("overdue_invoices", { invoices, asOfDate: "2026-12-09" });
  assert.equal(report.overdue_count, 3);
  assert.match(report.text, /1–7 days: 1/);
  assert.match(report.text, /8–30 days: 1/);
  assert.match(report.text, /over 30 days: 1/);
  assert.match(report.text, /Oldest overdue: 69 days/);
  assert.doesNotMatch(report.text, /INR|USD|EUR|₹|\$|€|300/);
  const runnerReport = buildRunnerReport("overdue_invoices", { invoices, asOfDate: "2026-12-09" });
  assert.equal(runnerReport.overdue_count, 3);
});


test("formats the reference date from timezone parts, independent of locale output ordering", () => {
  const instant = new Date("2026-12-09T20:00:00.000Z");
  assert.equal(novaDateOnlyInTimezone(instant, "Asia/Kolkata"), "2026-12-10");
  assert.equal(novaDateOnlyInTimezone(instant, "UTC"), "2026-12-09");
  assert.equal(novaDateOnlyInTimezone(instant, "America/Los_Angeles"), "2026-12-09");
});

test("overdue reports exclude normalized written-off status variants", () => {
  const report = buildNovaScheduledReport("overdue_invoices", {
    asOfDate: "2026-12-10",
    invoices: [
      { number: "written-off", status: "written-off", due_date: "2026-12-01", is_draft: false },
      { number: "written off", status: "Written Off", due_date: "2026-12-01", is_draft: false },
      { number: "still due", status: "partially_paid", due_date: "2026-12-01", is_draft: false },
    ],
  });
  assert.equal(report.overdue_count, 1);
  assert.match(report.text, /still due/);
  assert.doesNotMatch(report.text, /written-off|written off/);
});

test("open statuses survive paid substring and overview excludes void records",()=>{
  const invoices=["unpaid","partially_paid","paid","void","canceled","written off","draft"].map(status=>({status,total:100,currency:"INR"}));
  for(const build of [buildNovaScheduledReport,buildRunnerReport]){
    assert.match(build("pending_invoices",{invoices}).text,/Pending invoices: 2/);
    const overview=build("overview",{invoices,expenses:[{status:"cancelled"}],stock:[{quantity:2,low_stock:null},{quantity:0,low_stock:0}]}).text;
    assert.match(overview,/invoices: 3/);
    assert.match(overview,/window: 2/);
    assert.match(overview,/Expenses: 0/);
    assert.match(overview,/Low-stock items: 1/);
    assert.match(build("sales",{invoices:[{total:100}]}).text,/omitted/);
  }
});
