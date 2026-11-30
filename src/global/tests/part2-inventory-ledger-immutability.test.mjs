import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261130210000_part2_inventory_ledger_immutability.sql", import.meta.url),
  "utf8",
);

test("Part 2 inventory movements retain effective and posting timestamps", () => {
  assert.match(migration, /effective_at timestamptz/);
  assert.match(migration, /posted_at timestamptz/);
  assert.match(migration, /set effective_at = coalesce\(effective_at, created_at\)/);
  assert.match(migration, /set posted_at = coalesce\(posted_at, created_at\)/);
});

test("warehouse transfer movements retain both warehouse endpoints", () => {
  assert.match(migration, /source_warehouse_id uuid/);
  assert.match(migration, /destination_warehouse_id uuid/);
  assert.match(migration, /global_warehouse_stock_movements_transfer_locations_check/);
  assert.match(migration, /source_warehouse_id <> destination_warehouse_id/);
});

test("inventory movement history rejects updates and deletes", () => {
  assert.match(migration, /global\.reject_inventory_movement_mutation/);
  assert.match(migration, /before update or delete on global\.stock_movements/);
  assert.match(migration, /before update or delete on global\.warehouse_stock_movements/);
  assert.match(migration, /post a compensating movement instead/);
});

test("inventory ledger deletion is permitted only during workspace deletion", () => {
  assert.match(migration, /not exists \(select 1 from global\.workspaces w where w\.id = old\.workspace_id\)/);
});
