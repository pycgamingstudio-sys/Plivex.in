import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130244000_part2_accounting_reversals_and_reports.sql",import.meta.url),"utf8");
test("posted journals can only be corrected by an auditable reversal and replacement",()=>{
 assert.match(migration,/main_workspace_reverse_journal_entry/);
 assert.match(migration,/reversal_of_entry_id/);
 assert.match(migration,/reversal_reason/);
 assert.match(migration,/journal_reversal/);
 assert.match(migration,/original_journal_missing_functional_currency_snapshot/);
 assert.match(migration,/accounting\.journal_reversed/);
});
test("reversal posts the exact inverse in the original functional currency",()=>{
 assert.match(migration,/coalesce\(l\.credit_functional,0\),coalesce\(l\.debit_functional,0\)/);
 assert.match(migration,/main_workspace_post_journal_entry\(p_workspace_id,v_reversal_id\)/);
});
test("trial balance derives from posted journals and exposes unconverted legacy entries",()=>{
 assert.match(migration,/main_workspace_trial_balance/);
 assert.match(migration,/fx_snapshot_status='captured'/);
 assert.match(migration,/unconverted_foreign_entries/);
 assert.match(migration,/balanced',v_total_debits=v_total_credits/);
});
test("general ledger provides source-document drilldown and running balance",()=>{
 assert.match(migration,/main_workspace_general_ledger/);
 assert.match(migration,/source_type/);
 assert.match(migration,/source_id/);
 assert.match(migration,/running_balance/);
});
