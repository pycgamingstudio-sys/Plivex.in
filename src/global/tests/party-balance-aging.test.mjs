import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129235000_stage2_party_balance_aging.sql", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("receivables ageing uses due-date buckets, issued credit/debit notes and refund/payment ledgers", () => {
  assert.match(migration, /global\.invoice_payments/);
  assert.match(migration, /global\.invoice_refunds/);
  assert.match(migration, /global\.credit_debit_notes/);
  assert.match(migration, /note_type='credit' and status='issued'/);
  assert.match(migration, /note_type='debit' and status='issued'/);
  for (const bucket of ["current_minor","overdue_1_30_minor","overdue_31_60_minor","overdue_61_90_minor","overdue_91_plus_minor","undated_minor"]) {
    assert.ok(migration.includes(bucket), "missing AR/AP ageing bucket: " + bucket);
  }
  assert.match(migration, /payment_ledger_difference_minor/);
  assert.match(migration, /refund_ledger_difference_minor/);
});

test("payables ageing includes supplier credits and purchase payment ledger differences", () => {
  assert.match(migration, /global\.purchase_bill_payments/);
  assert.match(migration, /global\.supplier_credit_notes/);
  assert.match(migration, /supplier_credit_minor/);
  assert.match(migration, /net_payable_after_credits_minor/);
  assert.match(migration, /credit_surplus_minor/);
});

test("ageing is scoped to an active Main Workspace member with an accounting role", () => {
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role,'accountant'::app_role\]\)/);
  assert.match(migration, /global\.workspace_members/);
  assert.match(migration, /workspace_membership_required/);
  assert.match(migration, /revoke all on function public\.main_workspace_party_balance_aging\(text,date\) from public,anon/);
  assert.match(migration, /grant execute on function public\.main_workspace_party_balance_aging\(text,date\) to authenticated/);
});

test("accounting UI displays receivables/payables ageing and keeps the existing reconciliation if the new RPC is unavailable", () => {
  assert.match(panel, /main_workspace_party_balance_aging/);
  assert.match(panel, /Receivables ageing/);
  assert.match(panel, /Payables ageing/);
  assert.match(panel, /currentReports\?\.balances\.data/);
  assert.match(panel, /currentReports\?\.aging\.data/);
  assert.match(panel, /Retry reports/);
  assert.doesNotMatch(panel, /!partyBalances&&<p[^>]*>Party balance reconciliation is unavailable/);
  assert.ok(!panel.includes("Global accounting membership"));
});
