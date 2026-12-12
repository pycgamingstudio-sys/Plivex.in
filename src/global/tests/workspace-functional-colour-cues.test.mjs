import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const crm = read("../../components/workspace/WorkspaceCRMPanel.jsx");
const dashboard = read("../../components/dashboard/DashboardTab.jsx");
const sales = read("../../components/dashboard/SalesTab.jsx");
const purchase = read("../../components/dashboard/PurchaseTab.jsx");
const stock = read("../../components/dashboard/StockTab.jsx");

test("CRM pipeline stages communicate their meaning with distinct semantic colours", () => {
  for (const tone of [
    "New Lead", "bg-sky-500", "Qualified", "bg-cyan-500",
    "Proposal", "bg-amber-500", "Negotiation", "bg-violet-500",
    "Won", "bg-emerald-500", "Lost", "bg-rose-500"
  ]) assert.ok(crm.includes(tone), "missing CRM stage colour cue: " + tone);
});

test("CRM lead score and follow-up urgency are visually scannable", () => {
  assert.match(crm, /Lead score<\/span>/);
  assert.match(crm, /from-sky-500 via-cyan-500 to-emerald-500/);
  assert.match(crm, /overdue\?"border-rose-200 bg-rose-50 text-rose-700":"border-amber-200 bg-amber-50 text-amber-700"/);
  for (const tone of ["call:\"border-sky-200 bg-sky-50 text-sky-700\"","email:\"border-violet-200 bg-violet-50 text-violet-700\"","meeting:\"border-amber-200 bg-amber-50 text-amber-700\"","follow_up:\"border-cyan-200 bg-cyan-50 text-cyan-700\""]) assert.ok(crm.includes(tone), "missing CRM activity colour cue: " + tone);
});

test("approved dashboard pastels preserve distinct categories and other financial colours stay intact", () => {
  for (const tone of [
    "from-[#F8F4FF] to-[#F3EDFF]", "from-[#F4F8FF] to-[#EFF6FF]",
    "from-[#F4FBF6] to-[#EFFAF3]", "from-[#FFF6FB] to-[#FDF0F7]"
  ]) assert.ok(dashboard.includes(tone), "existing dashboard card colour changed: " + tone);
  assert.match(sales, /from-\[#059669\] to-\[#10B981\]/);
  assert.match(sales, /from-\[#D97706\] to-\[#F59E0B\]/);
  assert.match(purchase, /from-\[#E11D48\] to-\[#F43F5E\]/);
  assert.match(purchase, /from-\[#059669\] to-\[#10B981\]/);
  assert.match(stock, /from-\[#059669\] to-\[#10B981\]/);
});
