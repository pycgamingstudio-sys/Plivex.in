import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../../supabase/functions/workspace-approvals/index.ts", import.meta.url), "utf8");

test("approval API authenticates the caller and resolves the Main Workspace from membership", () => {
  assert.match(source, /auth\.getUser\(\)/);
  assert.match(source, /from\("workspace_members"\)/);
  assert.match(source, /eq\("workspace_id", workspaceId\)/);
  assert.match(source, /eq\("user_id", user\.id\)/);
  assert.doesNotMatch(source, /body\.workspaceId|body\.userId/);
});

test("approval writes are permission-checked and routed through server-only RPCs", () => {
  assert.match(source, /main_workspace_user_has_permission/);
  assert.match(source, /main_workspace_set_approval_policy_v2/);
  assert.match(source, /main_workspace_request_approval_v2/);
  assert.match(source, /main_workspace_decide_approval_v2/);
  assert.match(source, /main_workspace_cancel_approval_v2/);
  assert.match(source, /approval\.decide/);
  assert.match(source, /workspace\.configure/);
});

test("approval snapshots are read from workspace-owned records and bank allocations validate their linked target", () => {
  assert.match(source, /eq\("workspace_id", ctx\.workspaceId\)/);
  assert.match(source, /APPROVAL_AMOUNT_MISMATCH/);
  assert.match(source, /APPROVAL_CURRENCY_MISMATCH/);
  assert.match(source, /APPROVAL_JOURNAL_NOT_BALANCED/);
  assert.match(source, /related_invoice: invoice/);
  assert.match(source, /related_expense: expense/);
});

test("parallel approval groups and context conditions are allowlisted", () => {
  assert.match(source, /CONDITION_KEYS/);
  assert.match(source, /approval_groups/);
  assert.match(source, /safeStringList/);
  assert.match(source, /request\.decide/);
});

test("payroll finalization policy is configurable through the shared approval API", () => {
  assert.match(source, /"payroll\.finalize"/);
});
