import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../../../supabase/migrations/20261217220000_main_workspace_invoice_payment_ledger.sql");
const bankBridge = read("../../../supabase/migrations/20261217230000_main_workspace_bank_invoice_payment_bridge.sql");
const reversals = read("../../../supabase/migrations/20261217240000_main_workspace_invoice_payment_reversals.sql");
const paymentFunction = read("../../../supabase/functions/record-invoice-payment/index.ts");
const listInvoices = read("../../../supabase/functions/list-invoices/index.ts");
const statusFunction = read("../../../supabase/functions/set-invoice-status/index.ts");
const stores = read("../../lib/stores.js");
const sales = read("../../components/dashboard/SalesTab.jsx");
const bankUi = read("../../components/workspace/WorkspaceBankAccounting.jsx");
const paymentLogs = read("../../pages/PaymentLogs.jsx");

test("Main Workspace payment ledger is workspace-scoped, append-only and idempotent", () => {
  assert.match(migration, /unique \(workspace_id, idempotency_key\)/);
  assert.match(migration, /public\.has_ws_role\(p_workspace_id,array\['admin'.*'manager'.*'accountant'/s);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /payment_exceeds_outstanding/);
  assert.match(migration, /grant select on public\.main_workspace_invoice_payments to authenticated/);
  assert.match(migration, /revoke all on public\.main_workspace_invoice_payments from public, anon, authenticated/);
});

test("recorded receipts, not a manual status toggle, determine Paid status", () => {
  assert.match(migration, /invoice_paid_status_requires_full_payment_ledger/);
  assert.match(migration, /invoice_with_recorded_payments_is_immutable/);
  assert.match(migration, /invoice_lines_cannot_change_after_payment_is_recorded/);
  assert.match(paymentFunction, /main_workspace_record_invoice_payment/);
  assert.match(paymentFunction, /db\.rpc\("main_workspace_record_invoice_payment"/);
  assert.match(statusFunction, /Payment status is derived from recorded receipts/);
});

test("payment reversals are append-only, permissioned and restore net invoice balances", () => {
  assert.match(reversals, /main_workspace_invoice_payment_reversals/);
  assert.match(reversals, /main_workspace_reverse_invoice_payment/);
  assert.match(reversals, /reversal_exceeds_unreversed_payment/);
  assert.match(reversals, /sales\.invoice_payment_reversed/);
  assert.match(reversals, /greatest\(0,.*sum\(amount\)/s);
  assert.match(listInvoices, /main_workspace_invoice_payment_reversals\(\*\)/);
  assert.match(stores, /reversals:/);
  assert.match(paymentLogs, /Record payment reversal/);
  assert.match(paymentLogs, /main_workspace_reverse_invoice_payment/);
});

test("bank statement credits settle invoices through the canonical Main Workspace payment ledger", () => {
  assert.match(bankBridge, /main_workspace_bank_invoice_allocations/);
  assert.match(bankBridge, /main_workspace_record_invoice_payment/);
  assert.match(bankBridge, /main_workspace_list_bank_payment_invoices/);
  assert.match(bankBridge, /allocation_exceeds_unallocated_bank_amount/);
  assert.match(bankBridge, /partially_matched/);
  assert.match(bankUi, /main_workspace_list_bank_payment_invoices/);
  assert.match(bankUi, /main_workspace_allocate_bank_credit_to_main_invoice/);
});

test("invoice list and workspace mapper expose persisted payment history and balances", () => {
  assert.match(listInvoices, /main_workspace_invoice_payments\(\*\)/);
  assert.match(stores, /main_workspace_invoice_payments/);
  assert.match(stores, /amountPaid:/);
  assert.match(stores, /outstandingAmount:/);
});

test("Sell UI records partial receipts and displays the real payment history", () => {
  assert.match(sales, /recordInvoicePayment/);
  assert.match(sales, /Record payment/);
  assert.match(sales, /Partially paid/);
  assert.match(sales, /paymentDialog/);
  assert.match(paymentFunction, /payment_exceeds_outstanding/);
  assert.match(sales, /outstandingAmount/);
  assert.doesNotMatch(sales, /onClick=\{\(\) => toggleStatus\(it\)\} title="Change status"/);
});

test("Payment Logs reads server invoice payment records instead of local editable mock entries", () => {
  assert.match(paymentLogs, /listInvoices/);
  assert.match(paymentLogs, /main_workspace_invoice_payments/);
  assert.doesNotMatch(paymentLogs, /KEYS\.paymentLogs|saveList|cycle\(id/);
});
