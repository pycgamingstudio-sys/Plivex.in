import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration=await readFile(new URL("../../../supabase/migrations/20261218090000_main_workspace_batch_quality_audit.sql",import.meta.url),"utf8");
const ui=await readFile(new URL("../../components/workspace/WorkspaceBatchQualityControls.jsx",import.meta.url),"utf8");
const serialUi=await readFile(new URL("../../components/workspace/WorkspaceSerialTraceability.jsx",import.meta.url),"utf8");

test("batch quality register is workspace and role scoped",()=>{
 assert.match(migration,/main_workspace_list_batch_quality/);
 assert.match(migration,/has_ws_role/);
 assert.match(migration,/where b\.workspace_id=p_workspace_id/);
});
test("quality updates reject expired releases and require manager approval for restricted states",()=>{
 assert.match(migration,/expired_batch_cannot_be_released/);
 assert.match(migration,/manager_approval_required/);
 assert.match(migration,/quality_rejected/);
});
test("batch quality history is append-only",()=>{
 assert.match(migration,/inventory_batch_control_events/);
 assert.match(migration,/batch_quality_events_are_immutable/);
 assert.match(migration,/before update or delete/);
});
test("UI calls authenticated RPCs and renders batch history without direct service-table access",()=>{
 assert.match(ui,/main_workspace_list_batch_quality/);
 assert.match(ui,/main_workspace_set_batch_quality/);
 assert.doesNotMatch(ui,/\.from\(["']inventory_batch_controls["']\)/);
 assert.match(serialUi,/main_workspace_register_inventory_serials/);
});
