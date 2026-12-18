import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration=await readFile(new URL("../../../supabase/migrations/20261217150000_main_workspace_stock_count_register.sql",import.meta.url),"utf8");
const ui=await readFile(new URL("../../components/workspace/WorkspaceInventoryCounts.jsx",import.meta.url),"utf8");

test("stock count listing is workspace-scoped and role-gated",()=>{
 assert.match(migration,/main_workspace_list_stock_counts/);
 assert.match(migration,/has_ws_role/);
 assert.match(migration,/p_workspace_id/);
});

test("stock count references enforce workspace-composite warehouse and stock relationships",()=>{
 assert.match(migration,/inventory_stock_counts_workspace_warehouse_fk/);
 assert.match(migration,/inventory_stock_count_lines_workspace_stock_fk/);
 assert.match(migration,/not valid/);
 assert.match(migration,/stock_changed_since_count_started/);
 assert.match(migration,/for update of s/);
});

test("approval rejects stale stock snapshots rather than overwriting intervening movements",()=>{
 assert.match(migration,/s\.quantity is distinct from l\.system_quantity/);
 assert.match(migration,/snapshot_quantity/);
});

test("UI uses the existing transactional count workflow and does not query service-only tables directly",()=>{
 for(const name of ["main_workspace_list_stock_counts","main_workspace_create_stock_count","main_workspace_set_stock_count_line","main_workspace_submit_stock_count","main_workspace_approve_stock_count"]) assert.ok(ui.includes(name),name);
 assert.doesNotMatch(ui,/\.from\("inventory_stock_counts"\)/);
 assert.doesNotMatch(ui,/\.from\("inventory_stock_count_lines"\)/);
});
