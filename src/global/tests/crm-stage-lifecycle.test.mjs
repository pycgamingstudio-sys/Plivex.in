import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync(
  new URL("../../../supabase/migrations/20261129050000_stage2_crm_stage_lifecycle.sql", import.meta.url),
  "utf8",
);
const panel = fs.readFileSync(
  new URL("../../components/workspace/WorkspaceCRMPanel.jsx", import.meta.url),
  "utf8",
);

test("CRM stage lifecycle is server-authorized and workspace scoped", () => {
  assert.match(migration, /main_workspace_manage_crm_stage/);
  assert.match(migration, /has_ws_role\([\s\S]*admin[\s\S]*manager/);
  assert.match(migration, /where workspace_id=p_workspace_id and id=p_stage_id for update/i);
  assert.match(migration, /stage_has_leads/);
  assert.match(migration, /stage_name_or_terminal_conflict/);
  assert.match(migration, /crm\.stage_(created|updated)/);
  assert.match(migration, /revoke all on function public\.main_workspace_manage_crm_stage[\s\S]*from public,anon/i);
});

test("CRM stage creation uses the audited lifecycle RPC", () => {
  assert.match(panel, /rpc\("main_workspace_manage_crm_stage"/);
  assert.doesNotMatch(panel, /from\("workspace_crm_stages"\)\.insert/);
});

test("CRM stage rename preserves lead links and archive/reorder operations are guarded", () => {
  assert.match(migration, /v_old_name:=v_stage\.name/);
  assert.match(migration, /where workspace_id=p_workspace_id and stage=v_old_name/);
  assert.match(migration, /last_active_stage/);
  assert.match(migration, /greatest\\(0,least\\(p_position,count\\(\\*\\)-1\\)\\)/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(panel, /const moveStage=/);
  assert.match(panel, /const setTerminalStage=/);
  assert.match(panel, /aria-label=\{"Move "\+stage\+" earlier"\}/);
});
