import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130140000_part1_entity_branch_hardening.sql",import.meta.url),"utf8");
test("legal entity ownership is also enforced for quotations and journals",()=>{
 assert.match(sql,/quotations_workspace_branch_fkey/);assert.match(sql,/journal_entries_workspace_branch_fkey/);
 assert.match(sql,/quotations_financial_context_guard/);assert.match(sql,/journal_entries_financial_context_guard/);
});
test("default entity changes validate the target before replacing the current default",()=>{
 assert.match(sql,/if not found then return jsonb_build_object\('ok',false,'reason','legal_entity_not_found'\); end if;[\s\S]*?set is_default=false/);
 assert.match(sql,/cannot_archive_last_active_entity/);
});
test("entity edits cannot rewrite country or functional currency after use",()=>{
 assert.match(sql,/entity_has_financial_history/);assert.match(sql,/global\.purchase_orders/);
 assert.match(sql,/global\.quotations/);assert.match(sql,/global\.journal_entries/);
});
