import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129170000_stage2_party_balance_reconciliation.sql", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("customer balances reconcile cached invoice payments against the immutable payment ledger", () => {
  assert.match(migration, /global\.invoice_payments/);
  assert.match(migration, /global\.invoice_refunds/);
  assert.match(migration, /ledger_difference_minor/);
  assert.match(migration, /accounts_receivable/);
  assert.match(migration, /sum\\(greatest\\(i\\.total_minor-i\\.amount_paid_minor,0\\)\\)::bigint outstanding_minor/);
  assert.match(migration, /lower\(coalesce\(i\.status,\x27\x27\)\) not in \(\x27draft\x27,\x27cancelled\x27,\x27canceled\x27,\x27void\x27\)/);
});

test("supplier balances reconcile purchase payments and supplier credit notes by currency", () => {
  assert.match(migration, /global\.purchase_bill_payments/);
  assert.match(migration, /global\.supplier_credit_notes/);
  assert.match(migration, /net_payable_after_credits_minor/);
  assert.match(migration, /credit_surplus_minor/);
  assert.ok(migration.includes("cr.supplier_key = case"));
  assert.ok(migration.includes("when ap.supplier_id is not null then ap.supplier_id::text"));
  assert.ok(!migration.includes("cr.supplier_key in (ap.supplier_id::text"));
  assert.match(migration, /accounts_payable/);
  assert.match(migration, /sum\\(greatest\\(coalesce\\(b\\.total_minor,0\\)-b\\.amount_paid_minor,0\\)\\)::bigint outstanding_minor/);
  assert.match(migration, /lower\(coalesce\(b\.status,\x27\x27\)\) not in \(\x27draft\x27,\x27cancelled\x27,\x27canceled\x27,\x27void\x27\)/);
});

test("reconciliation is workspace- and role-scoped and is shown in accounting UI", () => {
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role,'accountant'::app_role\]\)/);
  assert.match(migration, /global\.workspace_members/);
  assert.match(panel, /main_workspace_party_balance_reconciliation/);
  assert.match(panel, /Customer & supplier balance reconciliation/);
});
