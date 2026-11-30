import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130244000_part2_accounting_reversals_and_reports.sql",import.meta.url),"utf8");
const ui=readFileSync(new URL("../../components/workspace/WorkspaceAccountingReports.jsx",import.meta.url),"utf8");
test("general ledger RPC exposes the account and stable entry id fields used by the UI",()=>{
 assert.match(migration,/'entry_id',id/);
 assert.match(migration,/'account',v_account/);
 assert.match(migration,/'currency_code',v_currency/);
 assert.match(ui,/p_account_id:selectedAccount\.id/);
});
test("accounting report UI uses the functional-currency trial balance and flags unconverted legacy entries",()=>{
 assert.match(ui,/p_period_start:"0001-01-01"/);
 assert.match(ui,/unconverted_foreign_entries/);
 assert.match(ui,/debit_balance:Math\.max/);
 assert.match(ui,/credit_balance:Math\.max/);
});
