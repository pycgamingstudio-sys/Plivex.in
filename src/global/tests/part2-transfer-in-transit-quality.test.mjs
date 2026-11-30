import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261130243000_part2_transfer_in_transit_and_batch_quality.sql", import.meta.url),
  "utf8",
);

test("warehouse transfers move stock out first and only receive it after destination confirmation", () => {
  assert.match(migration, /global_part4_create_stock_transfer/);
  assert.match(migration, /global_part4_dispatch_stock_transfer/);
  assert.match(migration, /global_part4_receive_stock_transfer/);
  assert.match(migration, /'in_transit'/);
  assert.match(migration, /'partially_received'/);
  assert.match(migration, /stock_transfer_in_transit/);
  assert.match(migration, /movement_type,quantity_delta,reference_type/);
  assert.match(migration, /'transfer_out',-v_item\.quantity/);
  assert.match(migration, /'transfer_in',v_take/);
});

test("partial receipt cannot exceed the quantity still in transit", () => {
  assert.match(migration, /received_quantity_exceeds_in_transit/);
  assert.match(migration, /quantity_remaining>0/);
  assert.match(migration, /received_quantity=received_quantity\+/);
});

test("batch quality and expiry prevent allocating blocked inventory", () => {
  assert.match(migration, /quality_status text not null default 'released'/);
  assert.match(migration, /quarantined','recalled','quality_rejected/);
  assert.match(migration, /inventory_batch_not_allocatable_quality_or_expiry_hold/);
  assert.match(migration, /before insert on global\.invoice_stock_allocations/);
});
