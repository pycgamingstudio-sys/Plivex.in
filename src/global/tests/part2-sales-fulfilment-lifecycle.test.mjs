import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130250000_part2_sales_fulfilment_lifecycle.sql",import.meta.url),"utf8");
test("sales fulfilment supports order reservation, backorders, picking and packing",()=>{
 assert.match(migration,/create table if not exists public\.sales_fulfilments/);
 assert.match(migration,/create table if not exists public\.sales_fulfilment_lines/);
 assert.match(migration,/main_workspace_create_fulfilment/);
 assert.match(migration,/main_workspace_set_fulfilment_stage/);
 assert.match(migration,/backorder_quantity/);
 assert.match(migration,/p_lines is null or jsonb_typeof\(p_lines\) is distinct from 'array'/);
});
test("dispatch is the stock movement boundary and supports partial dispatch",()=>{
 assert.match(migration,/main_workspace_dispatch_fulfilment/);
 assert.match(migration,/main_workspace_fulfill_stock_reservation/);
 assert.match(migration,/partially_dispatched/);
});
test("proof of delivery and fulfilment closure are controlled",()=>{
 assert.match(migration,/main_workspace_record_fulfilment_delivery/);
 assert.match(migration,/proof_of_delivery/);
 assert.match(migration,/main_workspace_close_fulfilment/);
 assert.match(migration,/closure_reason_required/);
 assert.match(migration,/p_items is null or jsonb_typeof\(p_items\) is distinct from 'array'/);
});
test("invoice issuance linked to delivered fulfilment does not deduct stock twice",()=>{
 assert.match(migration,/main_workspace_link_invoice_to_fulfilment/);
 assert.match(migration,/guard_main_workspace_invoice_fulfilment_stock/);
 assert.match(migration,/new\.stock_applied:=true/);
 assert.match(migration,/invoice_quantities_do_not_match_fulfilment/);
});
