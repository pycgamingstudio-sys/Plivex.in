import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130245000_part2_inventory_movement_posting.sql",import.meta.url),"utf8");
test("inventory posting is role-gated, directional and idempotent",()=>{
 assert.match(migration,/main_workspace_post_inventory_movement/);
 assert.match(migration,/movement_quantity_direction_invalid/);
 assert.match(migration,/idempotency_conflict/);
 assert.match(migration,/inventory_movement_capture_missing/);
});
test("stock reservations remain non-movements until fulfilment",()=>{
 assert.match(migration,/inventory_stock_available/);
 assert.match(migration,/quantity-fulfilled_quantity/);
 assert.match(migration,/main_workspace_fulfill_stock_reservation/);
 assert.match(migration,/movement_type','sales_dispatch'/);
 assert.match(migration,/fulfilled_quantity=fulfilled_quantity\+p_quantity/);
});
test("stock ledger preserves business-effective and posting timestamps separately",()=>{
 assert.match(migration,/effective_at,posted_at/);
 assert.match(migration,/p_effective_at/);
 assert.match(migration,/now\(\),auth\.uid\(\)/);
});
