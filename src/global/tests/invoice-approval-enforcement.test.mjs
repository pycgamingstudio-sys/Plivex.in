import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129130000_stage2_invoice_approval_enforcement.sql", import.meta.url), "utf8");

test("configured invoice issue approval is enforced at the database write boundary", () => {
  assert.match(migration, /workspace_approval_policies/);
  assert.match(migration, /action_type=v_action/);
  assert.match(migration, /status='approved' and consumed_at is null/);
  assert.match(migration, /message='approval_required'/);
  assert.match(migration, /enforce_invoice_issue_approval/);
});

test("configured partial invoice payment approvals are single-use and amount-bound", () => {
  assert.match(migration, /global\.invoice_payments/);
  assert.match(migration, /action_type='invoice\.payment\.record'/);
  assert.match(migration, /round\(amount\*100\)::bigint=new\.amount_minor/);
  assert.match(migration, /consumed_at=now\(\),consumed_by=v_user/);
  assert.match(migration, /approval_already_consumed/);
  assert.match(migration, /enforce_invoice_payment_approval/);
});

test("approval enforcement triggers are not executable as client RPCs", () => {
  assert.match(migration, /revoke all on function public\.main_workspace_enforce_global_invoice_approval\(\) from public,anon,authenticated/);
  assert.match(migration, /revoke all on function public\.main_workspace_enforce_global_invoice_payment_approval\(\) from public,anon,authenticated/);
});
