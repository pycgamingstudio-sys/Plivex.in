import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130248000_part2_invoice_stock_ledger_alignment.sql",import.meta.url),"utf8");
test("invoice stock issue is atomic and idempotently claims the invoice",()=>{
 assert.match(migration,/update public\.invoices set stock_applied=true/);
 assert.match(migration,/and not stock_applied and not is_draft and status<>'Cancelled'/);
 assert.match(migration,/md5\(p_invoice_id::text\|\|':'\|\|v_item\.id::text\|\|':'\|\|v_stock\.id::text\)::uuid/);
});
test("invoice stock deductions and cancellation reversals enter the immutable ledger",()=>{
 assert.match(migration,/inventory_movement_type','sales_dispatch'/);
 assert.match(migration,/inventory_movement_type','customer_return'/);
 assert.match(migration,/inventory_source_type','invoice'/);
 assert.match(migration,/inventory_source_type','invoice_cancel'/);
 assert.match(migration,/inventory_actor_id/);
});
test("invoice stock allocation fails rather than silently clamping or overdrawing stock",()=>{
 assert.match(migration,/if v_remaining>0 then raise exception.*insufficient_stock/);
 assert.doesNotMatch(migration,/greatest\(0,\s*s\.quantity\s*-/);
});
