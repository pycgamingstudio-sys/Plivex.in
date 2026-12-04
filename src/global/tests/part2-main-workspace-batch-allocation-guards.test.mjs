import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130249000_part2_main_workspace_batch_allocation_guards.sql",import.meta.url),"utf8");
test("serial allocation rejects expired, quarantined, recalled and quality-rejected batches",()=>{
 assert.match(migration,/guard_main_workspace_serial_batch_quality/);
 assert.match(migration,/new\.status not in \('in_stock','reserved','sold'\)/);
 assert.match(migration,/batch_not_allocatable_quality_or_expiry_hold/);
 assert.match(migration,/least\(v_batch_expiry,v_control_expiry\)/);
});
test("invoice stock allocation validates batch identity and quality controls",()=>{
 assert.match(migration,/guard_main_workspace_invoice_stock_allocation_batch_quality/);
 assert.match(migration,/invoice_stock_allocation_batch_mismatch/);
 assert.match(migration,/before insert on public\.invoice_stock_allocations/);
 assert.match(migration,/public\.inventory_batch_controls/);
});
