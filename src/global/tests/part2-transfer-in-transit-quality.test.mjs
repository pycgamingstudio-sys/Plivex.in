import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration = readFileSync(new URL("../../../supabase/migrations/20261130243000_part2_transfer_in_transit_and_batch_quality.sql", import.meta.url), "utf8");
test("legacy completed transfers keep their completed state and progress", () => {
  assert.doesNotMatch(migration, /alter column status set default 'draft'/);
  assert.match(migration, /sync_completed_transfer_item_progress/);
  assert.match(migration, /new\.received_quantity:=new\.quantity/);
  assert.match(migration, /update global\.stock_transfer_items i/);
});
test("legacy paired transfer movements receive valid source and destination metadata", () => {
  assert.match(migration, /fill_transfer_movement_locations/);
  assert.match(migration, /new\.source_warehouse_id:=coalesce/);
  assert.match(migration, /transfer_movement_location_mismatch/);
});
test("staged transfers preserve batch traceability and quality through transit", () => {
  assert.match(migration, /quality_status text not null default 'released'/);
  assert.match(migration, /supplier_reference text/);
  assert.match(migration, /manufactured_on date/);
  assert.match(migration, /v_batch\.quality_status/);
  assert.match(migration, /v_transit\.quality_status/);
  assert.match(migration, /inventory_batches\.quality_status='recalled'/);
});
test("legacy immediate transfer cannot launder quality-held batches", () => {
  assert.match(migration, /guard_legacy_quality_hold_transfer/);
  assert.match(migration, /transfer_contains_quality_held_batch_use_staged_transfer/);
  assert.match(migration, /plivex\.allow_quality_hold_transfer/);
});
test("staged transfer requires unique product lines", () => {
  assert.match(migration, /duplicate_product_lines_not_supported/);
});
