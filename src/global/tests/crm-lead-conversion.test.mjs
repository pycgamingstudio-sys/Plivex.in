import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261128150000_stage2_crm_lead_conversion.sql", import.meta.url), "utf8");
const ownershipGuard = await readFile(new URL("../../../supabase/migrations/20261129010000_stage2_crm_lead_conversion_owner_guard.sql", import.meta.url), "utf8");
const auditMigration = await readFile(new URL("../../../supabase/migrations/20261128180000_stage2_crm_change_audit.sql", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceCRMPanel.jsx", import.meta.url), "utf8");

test("lead conversion is a server-side, workspace-scoped, row-locked operation", () => {
  assert.match(migration, /security definer/);
  assert.match(migration, /has_ws_role\(\s*p_workspace_id/);
  assert.match(migration, /where workspace_id = p_workspace_id and id = p_lead_id\s+for update/);
  assert.match(migration, /lower\(coalesce\(v_lead\.stage, ''\)\) = 'lost'/);
});

test("lead conversion creates a client and preserves the original lead and attribution", () => {
  assert.match(migration, /insert into public\.clients/);
  assert.match(migration, /update public\.leads\s+set client_id = v_client_id, stage = 'Won'/);
  assert.match(auditMigration, /crm\.lead_converted/);
  assert.match(migration, /insert into public\.lead_activities/);
  assert.match(migration, /'duplicate', true/);
});

test("CRM exposes explicit conversion and reports already-linked clients", () => {
  assert.match(panel, /main_workspace_convert_lead_to_client/);
  assert.match(panel, /Convert to client/);
  assert.match(panel, /Linked client:/);
  assert.match(panel, /selected\.client_id/);
});

test("SECURITY DEFINER lead conversion enforces employee ownership before returning or creating a client", () => {
  assert.match(ownershipGuard, /security definer/i);
  assert.match(ownershipGuard, /has_ws_role\(p_workspace_id, array\[\x27admin\x27::app_role, \x27manager\x27::app_role\]\)/i);
  assert.match(ownershipGuard, /v_lead\.owner_id is distinct from v_user/i);
  assert.match(ownershipGuard, /return jsonb_build_object\(\x27ok\x27, false, \x27reason\x27, \x27forbidden\x27\)/i);
  assert.ok(ownershipGuard.indexOf("v_lead.owner_id is distinct from v_user") < ownershipGuard.indexOf("if v_lead.client_id is not null"));
});
