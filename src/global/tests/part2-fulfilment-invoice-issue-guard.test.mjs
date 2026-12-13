import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130250000_part2_sales_fulfilment_lifecycle.sql",import.meta.url),"utf8");
test("invoice issue rechecks stock quantities against delivered fulfilment after draft edits",()=>{
 const start=migration.indexOf("create or replace function public.guard_main_workspace_invoice_fulfilment_stock");
 const body=migration.slice(start,migration.indexOf("$function$;",start)+11);
 assert.match(body,/public\.invoice_items/);
 assert.match(body,/public\.sales_fulfilment_lines/);
 assert.match(body,/invoice_quantities_do_not_match_fulfilment/);
 assert.match(body,/new\.stock_applied:=true/);
});
