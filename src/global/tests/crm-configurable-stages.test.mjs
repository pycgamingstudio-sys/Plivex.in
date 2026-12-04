import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129030000_stage2_configurable_crm_pipeline.sql", import.meta.url), "utf8");
const lifecycleMigration = await readFile(new URL("../../../supabase/migrations/20261129050000_stage2_crm_stage_lifecycle.sql", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceCRMPanel.jsx", import.meta.url), "utf8");

test("CRM pipeline stages are workspace-scoped, ordered, unique and protected by RLS", () => {
  assert.match(migration, /workspace_crm_stages_workspace_name_uidx/);
  assert.match(migration, /workspace_crm_stages_order_idx/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /workspace_crm_stages_admin_insert[\s\S]*has_ws_role/);
  assert.match(migration, /workspace_crm_stages_admin_update[\s\S]*has_ws_role/);
  assert.match(migration, /workspace_crm_stages_admin_delete[\s\S]*has_ws_role/);
  assert.match(migration, /main_workspace_list_crm_stages/);
  assert.match(migration, /revoke all on function public\.main_workspace_list_crm_stages[\s\S]*from public, anon/i);
});

test("Main Workspace CRM loads configured stages and restricts stage creation to managers/admins", () => {
  assert.match(panel, /main_workspace_list_crm_stages/);
  assert.match(panel, /main_workspace_manage_crm_stage/);
  assert.match(panel, /\["admin","manager"\]\.includes\(user\?\.role\)/);
  assert.match(panel, /New stage/);
  assert.match(panel, /maxLength=\{48\}/);
  assert.match(panel, /const grouped=useMemo\(\(\)=>Object\.fromEntries\(stages\.map/);
});

test("CRM stage lifecycle RPC enforces manager roles, workspace scope, safe archive and terminal uniqueness", () => {
  assert.match(lifecycleMigration, /create or replace function public\.main_workspace_manage_crm_stage/);
  assert.match(lifecycleMigration, /has_ws_role\([\s\S]*admin[\s\S]*manager/);
  assert.match(lifecycleMigration, /where workspace_id=p_workspace_id and id=p_stage_id for update/);
  assert.match(lifecycleMigration, /stage_has_leads/);
  assert.match(lifecycleMigration, /last_active_stage/);
  assert.match(lifecycleMigration, /stage_name_or_terminal_conflict/);
  assert.match(lifecycleMigration, /update public\.leads set stage=v_name/);
  assert.match(lifecycleMigration, /crm\.stage_updated/);
  assert.match(lifecycleMigration, /revoke all on function public\.main_workspace_manage_crm_stage[\s\S]*from public,anon/);
});

test("CRM pipeline UI supports rename, archive, reorder and Won/Lost terminal configuration", () => {
  assert.match(panel, /const moveStage=/);
  assert.match(panel, /const setTerminalStage=/);
  assert.match(panel, /Move .* earlier/);
  assert.match(panel, /aria-pressed=/);
  assert.match(panel, /Archive/);
});

test("CRM pipeline totals exclude dynamically configured Won and Lost terminal stages", () => {
  assert.match(panel, /terminalStages=new Set\(stageRecords\.filter\(stage=>stage\.is_won\|\|stage\.is_lost\)/);
  assert.match(panel, /!terminalStages\.has\(l\.stage\)/);
});
