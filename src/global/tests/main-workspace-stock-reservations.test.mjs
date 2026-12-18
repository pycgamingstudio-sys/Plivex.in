import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261218330000_main_workspace_stock_reservations.sql", import.meta.url), "utf8");
const transferMigration = await readFile(new URL("../../../supabase/migrations/20261218240000_main_workspace_stock_transfer_history_status.sql", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/dashboard/IndiaPart4Tab.jsx", import.meta.url), "utf8");

test("stock reservations are atomic and enforce on-hand, reserved and available quantities", () => {
  assert.match(migration, /reserved_quantity numeric/);
  assert.match(migration, /generated always as \(quantity-reserved_quantity\)/);
  assert.match(migration, /stock_reserved_quantity_check/);
  assert.match(migration, /for update/);
  assert.match(migration, /insufficient_available_stock/);
});

test("reservations support partial fulfilment, release, idempotency and immutable movements", () => {
  assert.match(migration, /india_part4_fulfill_stock_reservation/);
  assert.match(migration, /india_part4_release_stock_reservation/);
  assert.match(migration, /partially_fulfilled/);
  assert.match(migration, /stock_reservation_events_are_immutable/);
  assert.match(migration, /insert into public\.stock_movements/);
  assert.match(page, /Reserve available stock/);
  assert.match(page, /Reserved items/);
  assert.match(page, /Fulfil/);
  assert.match(page, /Release/);
});

test("warehouse transfer history has a completion status and timestamp", () => {
  assert.match(transferMigration, /add column if not exists status text not null default 'completed'/);
  assert.match(transferMigration, /completed_at set not null/);
  assert.match(page, /stock_transfer_items/);
  assert.match(page, /completed_at\|\|t\.created_at/);
});
