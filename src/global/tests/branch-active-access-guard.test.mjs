import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const correction = await readFile(new URL("../../../supabase/migrations/20261129200000_stage2_branch_active_access_guard.sql", import.meta.url), "utf8");
const original = await readFile(new URL("../../../supabase/migrations/20261129150000_stage2_global_branch_data_scope.sql", import.meta.url), "utf8");

test("branch access requires an active workspace membership", () => {
  assert.match(correction, /wm\.workspace_id\s*=\s*p_workspace_id[\s\S]*wm\.user_id\s*=\s*p_user_id[\s\S]*wm\.status\s*=\s*'active'/i);
});

test("owner/admin bypasses branch membership only after the branch itself is verified active", () => {
  const activeBranch = correction.indexOf("b.status='active'");
  const adminBypass = correction.indexOf("wm.role in ('owner','admin')");
  const memberFallback = correction.indexOf("bm.status='active'");
  assert.ok(activeBranch >= 0, "active branch check must exist");
  assert.ok(adminBypass > activeBranch, "admin bypass must be nested after active branch check");
  assert.ok(memberFallback > adminBypass, "non-admin membership check must remain available");
  assert.match(correction, /b\.workspace_id=p_workspace_id[\s\S]*b\.id=p_branch_id[\s\S]*b\.status='active'/i);
});

test("ordinary members need an active membership for the exact workspace and branch", () => {
  assert.match(correction, /bm\.workspace_id=p_workspace_id[\s\S]*bm\.branch_id=p_branch_id[\s\S]*bm\.user_id=p_user_id[\s\S]*bm\.status='active'/i);
});

test("the correction retains least-privilege function execution grants", () => {
  assert.match(correction, /revoke all on function global\.has_branch_access\(uuid,uuid,uuid\) from public,anon/i);
  assert.match(correction, /grant execute on function global\.has_branch_access\(uuid,uuid,uuid\) to authenticated,service_role/i);
  assert.match(original, /create or replace function global\.has_branch_access/);
});

test("branch trigger uses the signed JWT role claim instead of deprecated auth.role()", async () => {
  const triggerMigration = await readFile(new URL("../../../supabase/migrations/20261129210000_stage2_branch_trigger_jwt_role.sql", import.meta.url), "utf8");
  assert.match(triggerMigration, /auth\.jwt\(\)\s*->>\s*'role'/i);
  assert.doesNotMatch(triggerMigration, /auth\.role\s*\(/i);
  assert.match(triggerMigration, /global\.has_branch_access\(new\.workspace_id,new\.branch_id,auth\.uid\(\)\)/i);
  assert.match(triggerMigration, /revoke all on function global\.enforce_branch_assignment\(\) from public,anon,authenticated/i);
});
