import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129030000_stage2_configurable_crm_pipeline.sql", import.meta.url), "utf8");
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
