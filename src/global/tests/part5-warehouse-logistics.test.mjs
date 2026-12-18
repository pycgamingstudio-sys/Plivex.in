import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20261218120000_main_workspace_warehouse_logistics.sql", "utf8");
const ui = readFileSync("src/components/workspace/WorkspaceWarehouseLogistics.jsx", "utf8");
const tab = readFileSync("src/components/dashboard/IndiaPart4Tab.jsx", "utf8");

test("Part 5 adds workspace-scoped bin locations and quantity balances", () => {
  assert.match(migration, /create table if not exists public\.warehouse_bins/i);
  assert.match(migration, /create table if not exists public\.inventory_bin_balances/i);
  assert.match(migration, /foreign key\(workspace_id,warehouse_id,stock_id\)/i);
  assert.match(migration, /insufficient_unallocated_stock/);
});

test("Part 5 bin operations are role-checked, idempotent and append-only", () => {
  for (const fn of ["main_workspace_create_warehouse_bin", "main_workspace_putaway_to_bin", "main_workspace_move_between_bins", "main_workspace_dispatch_from_bin"]) {
    assert.match(migration, new RegExp(`create or replace function public\\.${fn}`, "i"));
  }
  assert.match(migration, /unique\(workspace_id,idempotency_key\)/i);
  assert.match(migration, /inventory_bin_movements_are_immutable/);
  assert.match(migration, /revoke all on public\.warehouse_bins,public\.inventory_bin_balances,public\.inventory_bin_movements from public,anon,authenticated/i);
});

test("reserved dispatch is bound to the reservation source and cannot consume another order's stock", () => {
  assert.match(migration, /v_res\.source_document_type<>p_source_document_type/);
  assert.match(migration, /v_res\.source_document_id<>btrim\(p_source_document_id\)/);
  assert.match(migration, /stock_reserved_for_other_documents/);
  assert.match(migration, /main_workspace_fulfill_stock_reservation/);
  assert.match(migration, /main_workspace_post_inventory_movement/);
});

test("warehouse logistics UI uses scoped RPCs and is integrated into Inventory & Procurement", () => {
  for (const rpc of ["main_workspace_list_warehouse_logistics", "main_workspace_create_warehouse_bin", "main_workspace_putaway_to_bin", "main_workspace_move_between_bins", "main_workspace_reserve_stock", "main_workspace_release_stock_reservation", "main_workspace_dispatch_from_bin"]) {
    assert.ok(ui.includes(rpc), `Missing RPC call: ${rpc}`);
  }
  assert.match(tab, /WorkspaceWarehouseLogistics/);
  assert.match(tab, /\["logistics","Warehouse logistics"/);
});
