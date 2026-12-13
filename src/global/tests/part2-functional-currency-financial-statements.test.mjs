import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130254000_part2_functional_currency_financial_statements.sql",import.meta.url),"utf8");
test("P&L and Balance Sheet derive from posted functional-currency journal lines",()=>{
 assert.match(migration,/main_workspace_financial_statements/);
 assert.match(migration,/l\.debit_functional/);
 assert.match(migration,/l\.credit_functional/);
 assert.match(migration,/j\.fx_snapshot_status='captured'/);
 assert.match(migration,/j\.currency_code=v_currency/);
});
test("unconverted historical foreign journals are excluded and disclosed",()=>{
 assert.match(migration,/unconverted_foreign_entries/);
 assert.match(migration,/j\.fx_snapshot_status<>'captured'/);
});
test("financial statement balance sheet still exposes its reconciliation check",()=>{
 assert.match(migration,/balance_check/);
 assert.match(migration,/'balanced',abs\(v_check\)<0\.0001/);
});
