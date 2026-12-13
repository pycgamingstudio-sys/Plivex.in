import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261128130001_stage2_bank_statement_import_traceability.sql", import.meta.url), "utf8");
const matchMigration = readFileSync(new URL("../../../supabase/migrations/20261129235500_stage2_bank_refund_supplier_matches.sql", import.meta.url), "utf8");
const reconciliationMigration = readFileSync(new URL("../../../supabase/migrations/20261129235600_stage2_bank_reconciliation_unmatched_guard.sql", import.meta.url), "utf8");
const adjustmentMigration = readFileSync(new URL("../../../supabase/migrations/20261129235700_stage2_bank_reconciliation_adjustments.sql", import.meta.url), "utf8");
const bankPanel = readFileSync(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("bank statement imports retain original row provenance", () => {
  assert.match(migration, /add column if not exists source_row integer/);
  assert.match(migration, /add column if not exists raw_row jsonb/);
  assert.match(migration, /source_row,\s*raw_row/);
  assert.match(migration, /v_row->'rawRow'/);
});

test("bank statement import idempotency is serialized and payload-bound", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /request_fingerprint/);
  assert.match(migration, /idempotency_conflict/);
});

test("bank statement RPC enforces workspace roles and statement date bounds", () => {
  assert.match(migration, /has_ws_role\s*\(\s*p_workspace_id\s*,\s*array\['admin'::app_role,\s*'manager'::app_role,\s*'accountant'::app_role\]/);
  assert.match(migration, /p_start is not null and v_date < p_start/);
  assert.match(migration, /p_end is not null and v_date > p_end/);
  assert.match(migration, /revoke all on function public\.main_workspace_import_bank_statement/);
  assert.match(migration, /grant execute on function public\.main_workspace_import_bank_statement/);
});

test("bank match suggestions include customer refunds and supplier bills with tenant-safe links", () => {
  assert.match(matchMigration, /global\.invoice_refunds/);
  assert.match(matchMigration, /global\.purchase_bills/);
  assert.match(matchMigration, /matched_refund_workspace_id/);
  assert.match(matchMigration, /matched_purchase_bill_workspace_id/);
  assert.match(matchMigration, /r\.refund_date between/);
  assert.match(matchMigration, /b\.supplier_invoice_number=v_tx\.reference/);
  assert.match(matchMigration, /num_nonnulls\(v_tx\.matched_invoice_id,v_tx\.matched_expense_id,v_tx\.matched_refund_id,v_tx\.matched_purchase_bill_id\)<>1/);
  assert.match(matchMigration, /duplicate\x27,true/);
  assert.match(matchMigration, /revoke all on function public\.main_workspace_suggest_bank_matches/);
  assert.match(matchMigration, /grant execute on function public\.main_workspace_confirm_bank_match/);
  assert.match(matchMigration, /main_workspace_reject_bank_match/);
  assert.match(matchMigration, /bank\.transaction_match_rejected/);
});

test("bank accounting UI shows refund and supplier bill suggestions without auto-posting", () => {
  assert.match(bankPanel, /matched_refund_id/);
  assert.match(bankPanel, /matched_purchase_bill_id/);
  assert.match(bankPanel, /refund suggested/);
  assert.match(bankPanel, /supplier bill suggested/);
  assert.match(bankPanel, /Reject suggestion/);
  assert.match(bankPanel, /does not automatically mark an invoice paid; payment allocations are separate/);
});

test("bank reconciliation remains in review until all statement rows are matched or excluded", () => {
  assert.ok(reconciliationMigration.includes("status in ('unmatched','suggested')"));
  assert.ok(reconciliationMigration.includes("'unresolved_transactions'"));
  assert.ok(reconciliationMigration.includes("v_status:=case when abs(v_diff)<0.01 and v_unresolved=0 then 'reconciled' else 'needs_review' end"));
});

test("bank reconciliation adjustments are authorized, idempotent and explicitly non-ledger", () => {
  assert.ok(adjustmentMigration.includes("public.bank_reconciliation_adjustments"));
  assert.ok(adjustmentMigration.includes("array['admin'::app_role,'manager'::app_role]"));
  assert.ok(adjustmentMigration.includes("idempotency_conflict"));
  assert.ok(adjustmentMigration.includes("bank.reconciliation_adjustment_recorded"));
  assert.ok(adjustmentMigration.includes("'ledger_posted',false"));
  assert.ok(adjustmentMigration.includes("v_adjustment_minor::numeric/100"));
  assert.ok(adjustmentMigration.includes("revoke all on public.bank_reconciliation_adjustments from public,anon,authenticated"));
  assert.ok(bankPanel.includes('from("bank_reconciliation_adjustments")'));
  assert.ok(bankPanel.includes("Record adjustment"));
  assert.ok(bankPanel.includes("does not post a journal entry"));
});
