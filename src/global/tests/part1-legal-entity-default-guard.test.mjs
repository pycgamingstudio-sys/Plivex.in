import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130170000_part1_legal_entity_default_guard.sql",import.meta.url),"utf8");
test("archiving a default legal entity promotes another active entity atomically",()=>{
 assert.match(sql,/v_next_default/);assert.match(sql,/set is_default=true,updated_at=now\(\)[\s\S]*?status='archived'/);
 assert.match(sql,/cannot_archive_last_active_entity/);
});
test("entity update validates required country and currency explicitly",()=>{
 assert.match(sql,/p_country_code is null or p_country_code not in/);
 assert.match(sql,/p_base_currency_code is null or p_base_currency_code !~/);
});
test("entity archive refuses to orphan linked records",()=>{
 assert.match(sql,/entity_has_financial_history/);assert.match(sql,/global\.purchase_orders/);
 assert.match(sql,/global\.workspace_branches/);
});
