import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129140000_stage2_bank_journal_approval_gates.sql", import.meta.url), "utf8");
const enterprise = await readFile(new URL("../../components/workspace/WorkspaceEnterpriseControls.jsx", import.meta.url), "utf8");

test("journal and bank allocation approval policies are configurable through the sequential approval engine", () => {
  for (const action of ["journal.post","bank.credit.allocate","bank.debit.allocate"]) {
    assert.ok(migration.includes(action));
    assert.ok(enterprise.includes(action));
  }
  assert.match(enterprise, /workspace-approvals/); 
  assert.match(enterprise, /request\.create/);
  assert.match(migration, /main_workspace_consume_action_approval/);
});

test("journal posting consumes a single approved request bound to journal date and amount", () => {
  assert.match(migration, /enforce_journal_post_approval/);
  assert.match(migration, /sum\(debit\)/);
  assert.match(migration, /jsonb_build_object\('entry_date',new\.entry_date::text\)/);
  assert.match(migration, /consumed_at=now\(\),consumed_by=p_user_id/);
});

test("customer and supplier bank allocations require matching invoice or bill approval payloads", () => {
  assert.match(migration, /invoice_id',new\.invoice_id::text/);
  assert.match(migration, /purchase_bill_id',new\.purchase_bill_id::text/);
  assert.match(migration, /amount_minor',new\.amount_minor/);
  assert.match(migration, /approval_required/);
  assert.match(migration, /approval_already_consumed/);
});
