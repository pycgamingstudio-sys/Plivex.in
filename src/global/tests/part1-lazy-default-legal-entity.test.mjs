import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130180000_part1_lazy_default_legal_entity.sql",import.meta.url),"utf8");
test("new workspaces and business profiles provision a default legal entity",()=>{
 assert.match(sql,/global_workspace_default_legal_entity_provision/);
 assert.match(sql,/global_business_profile_legal_entity_sync/);
 assert.match(sql,/ensure_default_legal_entity/);
});
test("legacy workspaces lazily receive an entity before financial records or branches",()=>{
 assert.match(sql,/active_legal_entity_required/);
 assert.match(sql,/perform global\.ensure_default_legal_entity\(new\.workspace_id\)/);
 assert.match(sql,/global\.workspace_branches/);
});
test("entity provisioning preserves supported-country and functional-currency validation",()=>{
 assert.match(sql,/unsupported_legal_entity_context/);
 assert.match(sql,/base_currency_code=v_currency/);
});
