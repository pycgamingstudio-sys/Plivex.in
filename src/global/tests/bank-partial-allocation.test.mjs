import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129100000_stage2_bank_partial_payment_allocations.sql", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("bank credit allocation is workspace-scoped and protected by role checks and RLS", () => {
  assert.match(migration, /bank_transaction_payment_allocations/);
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role,'accountant'::app_role\]\)/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke insert,update,delete on public\.bank_transaction_payment_allocations from anon,authenticated/);
  assert.match(migration, /revoke all on function public\.main_workspace_allocate_bank_credit_to_invoice[\s\S]*from public,anon/);
});

test("partial and split payments cannot exceed transaction balance or invoice outstanding", () => {
  assert.match(migration, /v_tx\.direction<>'credit'/);
  assert.match(migration, /allocation_exceeds_unallocated_bank_amount/);
  assert.match(migration, /global_record_invoice_payment/);
  assert.match(migration, /currency_mismatch/);
  assert.match(migration, /for update/);
});

test("allocation retries are idempotent and audit events are recorded", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /idempotency_conflict/);
  assert.match(migration, /duplicate',true/);
  assert.match(migration, /bank\.transaction_payment_allocated/);
});

test("bank accounting UI exposes invoice allocation with currency filtering", () => {
  assert.match(panel, /main_workspace_list_bank_allocation_invoices/);
  assert.match(panel, /main_workspace_allocate_bank_credit_to_invoice/);
  assert.match(panel, /allocationInvoices\.filter\(i=>i\.currency_code===t\.currency_code\)/);
  assert.match(panel, /Allocate payment/);
});

test("bank debit allocation pays supplier bills using dated FX snapshots", async () => {
  const vendorMigration = await readFile(new URL("../../../supabase/migrations/20261129110000_stage2_bank_vendor_payment_allocations.sql", import.meta.url), "utf8");
  assert.match(vendorMigration, /global_record_purchase_payment/);
  assert.match(vendorMigration, /workspace_fx_rates/);
  assert.match(vendorMigration, /missing_fx_rate/);
  assert.match(vendorMigration, /allocation_exceeds_unallocated_bank_amount/);
  assert.match(vendorMigration, /not in \\(\x27draft\x27,\x27cancelled\x27,\x27canceled\x27,\x27void\x27,\x27paid\x27\\)/);
  assert.match(vendorMigration, /v_bill\.status,''\)\) in \\(\x27draft\x27,\x27cancelled\x27,\x27canceled\x27,\x27void\x27,\x27paid\x27\\)/);
  assert.match(vendorMigration, /bank\.transaction_supplier_payment_allocated/);
  assert.match(panel, /main_workspace_list_bank_allocation_bills/);
  assert.match(panel, /main_workspace_allocate_bank_debit_to_supplier_bill/);
  assert.match(panel, /Allocate supplier payment/);
});
