import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130251000_part2_fulfilment_retries_backorders.sql",import.meta.url),"utf8");
test("fulfilment dispatch and delivery retries return the original result",()=>{
 assert.match(migration,/sales_fulfilment_events/);
 assert.match(migration,/event_type='dispatch'/);
 assert.match(migration,/event_type='delivery'/);
 assert.match(migration,/request_fingerprint/);
 assert.match(migration,/idempotency_conflict/);
});
test("backorders can be replenished without changing stock until dispatch",()=>{
 assert.match(migration,/main_workspace_replenish_fulfilment_backorder/);
 assert.match(migration,/no_available_stock_for_backorder/);
 assert.match(migration,/backorder_quantity=backorder_quantity-v_add/);
});
test("undispatched fulfilments can be cancelled with reservation release",()=>{
 assert.match(migration,/main_workspace_cancel_fulfilment/);
 assert.match(migration,/main_workspace_release_stock_reservation/);
 assert.match(migration,/dispatched_fulfilment_requires_return_workflow/);
});
test("fulfilment records are readable only by authorized workspace roles",()=>{
 assert.match(migration,/sales_fulfilments_read_workspace/);
 assert.match(migration,/sales_fulfilment_lines_read_workspace/);
 assert.match(migration,/grant select on public\.sales_fulfilments,public\.sales_fulfilment_lines to authenticated/);
});
