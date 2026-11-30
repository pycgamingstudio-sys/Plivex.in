import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkspaceOperationalInsights } from "../analytics/operational-insights.js";
import { buildWorkspaceOperationalInsights as buildScheduledInsights } from "../../../supabase/functions/sweep-workspace-business-insights/_shared/operational-insights.mjs";

test("detects low stock, overdue invoices, late purchase orders and missed CRM follow-ups", () => {
  const result = buildWorkspaceOperationalInsights({
    asOf: "2026-11-30",
    stock: [{ name: "Sugar", quantity: 2, low_stock: 5, unit: "kg" }],
    invoices: [{ number: "INV-4", status: "pending", due_date: "2026-10-01", is_draft: false }],
    purchaseOrders: [{ supplier_name: "A", supplier_reference: "PO-1", status: "ordered", expected_date: "2026-11-01" }],
    leads: [{ name: "Lead A", next_follow_up_at: "2026-11-28T10:00:00Z" }],
  });
  assert.deepEqual(result.map((item) => item.type), ["low_stock", "overdue_invoices", "overdue_followups", "overdue_purchase_orders"]);
  assert.equal(result.find((item) => item.type === "overdue_invoices").severity, "high");
});

test("does not alert on draft or settled invoices, completed orders or future follow-ups", () => {
  const result = buildWorkspaceOperationalInsights({
    asOf: "2026-11-30",
    invoices: [
      { number: "D", status: "draft", is_draft: true, due_date: "2026-11-01" },
      { number: "P", status: "paid", due_date: "2026-11-01" },
    ],
    purchaseOrders: [{ status: "received", expected_date: "2026-11-01" }],
    leads: [{ name: "Future", next_follow_up_at: "2026-12-01T10:00:00Z" }],
  });
  assert.deepEqual(result, []);
});

test("detects expense spikes by currency with current-month run-rate, not mixed totals", () => {
  const expenses = [
    ...["2026-08-10", "2026-09-10", "2026-10-10"].map((date) => ({ date, amount: 1000, currency_code: "INR" })),
    { date: "2026-11-01", amount: 1000, currency_code: "INR" },
    { date: "2026-11-02", amount: 1000, currency_code: "INR" },
    ...["2026-08-10", "2026-09-10", "2026-10-10"].map((date) => ({ date, amount: 100, currency_code: "USD" })),
  ];
  const result = buildWorkspaceOperationalInsights({ asOf: "2026-11-02", expenses });
  const spike = result.find((item) => item.type === "unusual_expenses");
  assert.equal(spike.currency, "INR");
  assert.equal(spike.baseline, 1000);
  assert.equal(spike.amount, 30000);
});

test("detects falling sales against three completed months per currency", () => {
  const invoices = [
    { issue_date: "2026-07-10", total: 1000, currency: "INR", status: "issued" },
    { issue_date: "2026-08-10", total: 1000, currency: "INR", status: "issued" },
    { issue_date: "2026-09-10", total: 1000, currency: "INR", status: "issued" },
    { issue_date: "2026-10-10", total: 500, currency: "INR", status: "issued" },
  ];
  const result = buildWorkspaceOperationalInsights({ asOf: "2026-11-30", invoices });
  const falling = result.find((item) => item.type === "falling_sales");
  assert.equal(falling.currency, "INR");
  assert.equal(falling.amount, 500);
  assert.equal(falling.baseline, 1000);
});

test("keeps financial currencies separate and validates the reference date", () => {
  assert.throws(() => buildWorkspaceOperationalInsights({ asOf: "yesterday" }), /valid as-of date/);
  const result = buildWorkspaceOperationalInsights({
    asOf: "2026-11-30",
    invoices: [
      { issue_date: "2026-10-10", total: 1000, currency: "INR", status: "issued" },
      { issue_date: "2026-10-10", total: 100, currency: "USD", status: "issued" },
      { issue_date: "2026-07-10", total: 1000, currency: "INR", status: "issued" },
      { issue_date: "2026-08-10", total: 1000, currency: "INR", status: "issued" },
      { issue_date: "2026-09-10", total: 1000, currency: "INR", status: "issued" },
    ],
  });
  assert.equal(result.filter((item) => item.type === "falling_sales").length, 0);
});

test("scheduled sweep and live dashboard use identical signal rules", () => {
  const input = {
    asOf: "2026-11-30",
    stock: [{ name: "Sugar", quantity: 2, low_stock: 5, unit: "kg" }],
    invoices: [{ number: "INV-4", status: "pending", due_date: "2026-10-01", issue_date: "2026-10-01", total: 900, currency: "INR", is_draft: false }],
    purchaseOrders: [{ supplier_name: "A", supplier_reference: "PO-1", status: "ordered", expected_date: "2026-11-01" }],
    leads: [{ name: "Lead A", next_follow_up_at: "2026-11-28T10:00:00Z" }],
    expenses: [
      ...["2026-08-10", "2026-09-10", "2026-10-10"].map((date) => ({ date, amount: 1000, currency_code: "INR" })),
      { date: "2026-11-01", amount: 1000, currency_code: "INR" },
    ],
  };
  assert.deepEqual(buildScheduledInsights(input), buildWorkspaceOperationalInsights(input));
});

test("detects overdue CRM tasks and expired or soon-to-expire stock batches", () => {
  const result = buildWorkspaceOperationalInsights({
    asOf: "2026-11-30",
    leadActivities: [
      { activity_type: "call", body: "Call priority customer", due_at: "2026-11-28T10:00:00Z", completed_at: null },
      { activity_type: "meeting", due_at: "2026-11-30T12:00:00Z", completed_at: null },
      { activity_type: "email", due_at: "2026-11-20T12:00:00Z", completed_at: "2026-11-21T12:00:00Z" },
    ],
    inventoryBatches: [
      { batch_number: "EXPIRED-1", quantity: 4, expires_on: "2026-11-01" },
      { batch_number: "SOON-1", quantity: 2, expires_on: "2026-12-15" },
      { batch_number: "ZERO-1", quantity: 0, expires_on: "2026-12-01" },
      { batch_number: "LATER-1", quantity: 3, expires_on: "2027-02-01" },
    ],
  });
  assert.equal(result.find((item) => item.type === "overdue_tasks").count, 1);
  assert.equal(result.find((item) => item.type === "expired_inventory").count, 1);
  assert.equal(result.find((item) => item.type === "expiring_inventory").count, 1);
});

test("scheduled and live engines share task and expiry detection too", () => {
  const input = {
    asOf: "2026-11-30",
    leadActivities: [{ body: "Call customer", due_at: "2026-11-20T10:00:00Z" }],
    inventoryBatches: [{ batch_number: "B-1", quantity: 5, expires_on: "2026-12-10" }],
  };
  assert.deepEqual(buildScheduledInsights(input), buildWorkspaceOperationalInsights(input));
});
