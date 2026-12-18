import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261218330000_main_workspace_stock_reservation_register.sql", import.meta.url), "utf8");
const existing = await readFile(new URL("../../../supabase/migrations/20261130245000_part2_inventory_movement_posting.sql", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/dashboard/IndiaPart4Tab.jsx", import.meta.url), "utf8");
const transfer = await readFile(new URL("../../../supabase/migrations/20261218340000_main_workspace_transfer_reservation_guard.sql", import.meta.url), "utf8");

test("warehouse reservation register reuses the canonical immutable inventory reservation ledger", () => {
  assert.match(migration, /inventory_stock_reservations/);
  assert.match(migration, /remaining_quantity/);
  assert.match(existing, /inventory_stock_available/);
  assert.match(existing, /main_workspace_fulfill_stock_reservation/);
  assert.match(existing, /fulfilled_quantity=fulfilled_quantity\+p_quantity/);
  assert.doesNotMatch(migration, /create table if not exists public\.stock_reservations/);
});

test("warehouse UI shows on-hand, reserved and available quantities and supports partial fulfilment", () => {
  assert.match(page, /main_workspace_list_stock_availability/);
  assert.match(page, /india_part4_list_stock_reservations/);
  assert.match(page, /on_hand_quantity/);
  assert.match(page, /reserved_quantity/);
  assert.match(page, /available_quantity/);
  assert.match(page, /main_workspace_fulfill_stock_reservation/);
  assert.match(page, /main_workspace_release_stock_reservation/);
  assert.match(page, /Partial fulfilment quantity/);
  assert.match(transfer, /inventory_stock_reservations/);
  assert.match(transfer, /insufficient_available_stock/);
  assert.match(transfer, /available/);
});
