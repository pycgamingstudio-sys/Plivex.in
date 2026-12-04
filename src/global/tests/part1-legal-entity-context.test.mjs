import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130130001_part1_legal_entity_transaction_context.sql",import.meta.url),"utf8");
test("Main Workspace has separate legal entities and supports all seven configured markets",()=>{
 assert.match(sql,/create table if not exists global\.legal_entities/);
 for(const c of ["IN","US","GB","AE","CA","AU","SG"]) assert.match(sql,new RegExp("'"+c+"'"));
 assert.match(sql,/workspace_branches add column if not exists legal_entity_id/);
});
test("financial documents receive legal entity, country, functional currency and tax jurisdiction",()=>{
 assert.match(sql,/legal_entity_id uuid/);assert.match(sql,/functional_currency_code text/);
 assert.match(sql,/tax_jurisdiction_id text/);assert.match(sql,/apply_financial_transaction_context/);
 assert.match(sql,/branch_legal_entity_mismatch/);
});
test("entity administration is owner/admin-only and protects financial history",()=>{
 assert.match(sql,/v_role not in \('owner','admin'\)/);
 assert.match(sql,/entity_has_financial_history/);
 assert.match(sql,/legal_entity\.'\|\|p_action/);
});
