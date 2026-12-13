import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130244000_part2_accounting_reversals_and_reports.sql",import.meta.url),"utf8");
test("general ledger declares and returns account metadata",()=>{
 const start=migration.indexOf("create or replace function public.main_workspace_general_ledger");
 const body=migration.slice(start);
 assert.match(body,/v_account jsonb/);
 assert.match(body,/select jsonb_build_object\('id',a\.id,'code',a\.code,'name',a\.name\) into v_account/);
 assert.match(body,/'account',v_account/);
});
