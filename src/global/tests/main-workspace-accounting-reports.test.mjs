import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration=readFileSync(new URL("../../../supabase/migrations/20261128150000_main_workspace_accounting_reports.sql",import.meta.url),"utf8");
const panel=readFileSync(new URL("../../components/workspace/WorkspaceAccountingReports.jsx",import.meta.url),"utf8");
const bank=readFileSync(new URL("../../components/workspace/WorkspaceBankAccounting.jsx",import.meta.url),"utf8");
const cashFlowMigration=readFileSync(new URL("../../../supabase/migrations/20261129090000_main_workspace_cash_flow_statement.sql",import.meta.url),"utf8");
const cashFlowIntegration=readFileSync(new URL("../../../supabase/tests/main-workspace-cash-flow.integration.sql",import.meta.url),"utf8");

test("Main Workspace journal entries are restricted to the configured base currency",()=>{
  assert.match(migration,/select currency_code into v_base_currency from public\.workspace_settings/);
  assert.match(migration,/p_currency_code is distinct from v_base_currency/);
  assert.match(migration,/p_currency_code is null or p_currency_code !~/);
  assert.match(migration,/p_lines is null or jsonb_typeof\(p_lines\)<>'array'/);
  assert.match(migration,/reason','currency_mismatch/);
});

test("Trial balance is workspace-scoped, posted-only and reconciles debit and credit totals",()=>{
  assert.match(migration,/main_workspace_trial_balance/);
  assert.match(migration,/has_ws_role\(p_workspace_id/);
  assert.match(migration,/j\.status='posted'/);
  assert.match(migration,/debit_total/);
  assert.match(migration,/credit_total/);
  assert.match(migration,/abs\(v_debits-v_credits\)<0\.0001/);
});

test("General ledger reports opening and running balances in normal-balance direction",()=>{
  assert.match(migration,/main_workspace_general_ledger/);
  assert.match(migration,/v_account\.normal_balance='debit'/);
  assert.match(migration,/running_balance/);
  assert.match(migration,/j\.entry_date<p_from/);
});

test("Financial statements separate P&L and balance sheet and disclose balance check",()=>{
  assert.match(migration,/main_workspace_financial_statements/);
  assert.match(migration,/profit_loss/);
  assert.match(migration,/balance_sheet/);
  assert.match(migration,/current_period_profit/);
  assert.match(migration,/balance_check/);
  assert.match(migration,/grant execute on function public\.main_workspace_financial_statements/);
});

test("Accounting reports are integrated into the existing banking and journal workspace",()=>{
  assert.match(bank,/WorkspaceAccountingReports/);
  assert.match(panel,/main_workspace_trial_balance/);
  assert.match(panel,/main_workspace_financial_statements/);
  assert.match(panel,/main_workspace_general_ledger/);
  assert.match(panel,/Posted journals only/);
});

test("The journal UI cannot select a non-base currency",()=>{
  assert.match(bank,/Journals are recorded only in the Main Workspace base currency/);
  assert.match(bank,/<select className=\{field\} value=\{baseCurrency\} disabled>/);
  assert.doesNotMatch(bank,/\["INR","USD","GBP","AED","CAD","AUD","SGD"\]\.map/);
});

test("Journal and bank import UI reuse idempotency keys across retries",()=>{
  assert.match(bank,/journalKey/);
  assert.match(bank,/statementKey/);
  assert.match(bank,/p_idempotency_key:journalKey/);
  assert.match(bank,/p_idempotency_key:statementKey/);
});

test("Monthly close blocks journal creation and posting under the same advisory lock",()=>{
  const close=readFileSync(new URL("../../../supabase/migrations/20261128160000_main_workspace_accounting_period_close.sql",import.meta.url),"utf8");
  assert.match(close,/journal_entries_closed_period_guard/);
  assert.match(close,/before insert or update of entry_date,status on public\.journal_entries/);
  assert.match(close,/pg_advisory_xact_lock\(hashtextextended\(new\.workspace_id\|\|':'\|\|to_char\(v_period_start,'YYYY-MM'\),0\)\)/);
  assert.match(close,/unposted_journals_exist/);
  assert.match(close,/period_journal_totals_unbalanced/);
  assert.match(close,/main_workspace_close_accounting_period/);
  assert.match(close,/main_workspace_reopen_accounting_period/);
  assert.match(close,/has_ws_role\(p_workspace_id,array\['admin'::app_role\]\)/);
  assert.match(close,/accounting\.period\.reopened/);
});

test("Accounting periods cannot be closed before the calendar month has ended",()=>{
 const close=readFileSync(new URL("../../../supabase/migrations/20261128160000_main_workspace_accounting_period_close.sql",import.meta.url),"utf8");
 assert.match(close,/period_not_completed/);
 assert.match(close,/v_end>=current_date/);
});

test("Monthly close UI exposes administrator-only close and reopen actions",()=>{
  assert.match(bank,/Monthly accounting close/);
  assert.match(bank,/user\?\.role==="admin"&&/);
  assert.match(bank,/main_workspace_close_accounting_period/);
  assert.match(bank,/main_workspace_reopen_accounting_period/);
});

test("Closed accounting periods reject deletion and posted journal mutation",()=>{
 const close=readFileSync(new URL("../../../supabase/migrations/20261128160000_main_workspace_accounting_period_close.sql",import.meta.url),"utf8");
 assert.match(close,/journal_entries_closed_period_delete_guard/);
 assert.match(close,/journal_entries_posted_immutable/);
 assert.match(close,/journal_entry_lines_period_guard/);
 assert.match(close,/before insert or update or delete on public\.journal_entry_lines/);
 assert.match(close,/Posted journal entries are immutable/);
 assert.match(close,/Posted journal lines are immutable/);
 assert.match(close,/Journal lines cannot be moved between entries/);
 assert.match(close,/accounting_period_closed/);
});

test("Reopening requires a typed reason rather than an unlogged browser prompt",()=>{
 assert.match(bank,/Reason required to reopen a closed month/);
 assert.match(bank,/reopenReason\.trim\(\)\.length<5/);
 assert.doesNotMatch(bank,/window\.prompt/);
});

test("Historical balances from inactive chart accounts remain in trial balance, ledger and statements",()=>{
  assert.doesNotMatch(migration,/where a\.workspace_id=p_workspace_id and a\.is_active/);
  assert.doesNotMatch(migration,/where workspace_id=p_workspace_id and code=btrim\(p_account_code\) and is_active/);
  assert.match(migration,/where a\.workspace_id=p_workspace_id\s+group by a\.id/);
});

test("Balance sheet includes cumulative unclosed earnings through the as-of date",()=>{
  assert.match(migration,/v_unclosed_earnings/);
  assert.match(migration,/j\.entry_date<=p_to/);
  assert.match(migration,/total_equity_and_liabilities/);
  assert.match(migration,/v_assets_total-\(v_liabilities_total\+v_equity_total\+v_unclosed_earnings\)/);
  assert.match(panel,/Cumulative unclosed earnings included in equity reconciliation/);
});


test("Journal-line inserts cannot bypass posted-journal immutability or a closed accounting period",()=>{
 const close=readFileSync(new URL("../../../supabase/migrations/20261128160000_main_workspace_accounting_period_close.sql",import.meta.url),"utf8");
 assert.match(close,/create or replace function public\.guard_main_workspace_journal_line_mutation\(\)/);
 assert.match(close,/before insert or update or delete on public\.journal_entry_lines/);
 assert.match(close,/if v_status='posted' then/);
 assert.match(close,/pg_advisory_xact_lock/);
 assert.match(close,/where p\.workspace_id=v_workspace and p\.period_start=v_period_start and p\.status='closed'/);
});


test("Monthly close rejects individually unbalanced posted journals even when period totals offset",()=>{
 const close=readFileSync(new URL("../../../supabase/migrations/20261128160000_main_workspace_accounting_period_close.sql",import.meta.url),"utf8");
 assert.match(close,/posted_journal_unbalanced/);
 assert.match(close,/group by j\.id[\s\S]*having abs\(coalesce\(sum\(l\.debit\),0\)-coalesce\(sum\(l\.credit\),0\)\)>=0\.0001/);
 assert.match(close,/v_unbalanced>0/);
});


test("Current and future accounting months cannot be closed before the calendar month ends",()=>{
 const close=readFileSync(new URL("../../../supabase/migrations/20261128160000_main_workspace_accounting_period_close.sql",import.meta.url),"utf8");
 assert.match(close,/v_end>=current_date/);
 assert.match(close,/period_not_completed/);
});


test("Accounting period PostgreSQL integration scenarios run in the disposable Global replay workflow",()=>{
 const workflow=readFileSync(new URL("../../../.github/workflows/global-foundation.yml",import.meta.url),"utf8");
 const integration=readFileSync(new URL("../../../supabase/tests/main-workspace-accounting-periods.integration.sql",import.meta.url),"utf8");
 assert.match(workflow,/Run Main Workspace accounting period integration tests/);
 assert.match(workflow,/supabase\/tests\/main-workspace-accounting-periods\.integration\.sql/);
 assert.match(integration,/posted_journal_unbalanced/);
 assert.match(integration,/period_not_completed/);
 assert.match(integration,/Closed period accepted a new line on an existing draft/);
 assert.match(integration,/Posted journal accepted an appended line/);
});


test("Accounting period PostgreSQL integration verifies reopen reason, audit lifecycle and journal unlock",()=>{
 const integration=readFileSync(new URL("../../../supabase/tests/main-workspace-accounting-periods.integration.sql",import.meta.url),"utf8");
 assert.match(integration,/reopen_reason_required/);
 assert.match(integration,/Regression reopen after review/);
 assert.match(integration,/REG-REOPENED-HEADER/);
 assert.match(integration,/API-closed period accepted a new journal header/);
});


test("Accounting PostgreSQL integration covers journal currency, idempotency, posting and trial balance",()=>{
 const integration=readFileSync(new URL("../../../supabase/tests/main-workspace-accounting-periods.integration.sql",import.meta.url),"utf8");
 assert.match(integration,/main_workspace_create_journal_entry/);
 assert.match(integration,/currency_mismatch/);
 assert.match(integration,/idempotency_conflict/);
 assert.match(integration,/main_workspace_post_journal_entry/);
 assert.match(integration,/main_workspace_trial_balance/);
});


test("Accounting PostgreSQL integration exercises general ledger and financial statement reports",()=>{
 const integration=readFileSync(new URL("../../../supabase/tests/main-workspace-accounting-periods.integration.sql",import.meta.url),"utf8");
 assert.match(integration,/main_workspace_general_ledger/);
 assert.match(integration,/jsonb_array_length\(v_report->'entries'\)<>2/);
 assert.match(integration,/main_workspace_financial_statements/);
 assert.match(integration,/balance_sheet'->>'balanced'/);
});


test("Journal line loop treats each JSONB array element as a JSONB value, not a record",()=>{
  assert.match(migration,/for v_line in select value from jsonb_array_elements\(p_lines\) loop/);
  assert.match(migration,/v_account:=\(v_line->>'account_id'\)::uuid/);
  assert.doesNotMatch(migration,/v_line\.value->>/);
});


test("Cash flow report classifies posted cash movements and reconciles to opening and closing balances",()=>{
 assert.match(cashFlowMigration,/main_workspace_cash_flow_statement/);
 assert.match(cashFlowMigration,/cash_flow_activity/);
 assert.match(cashFlowMigration,/j\.status='posted'/);
 assert.match(cashFlowMigration,/opening_cash/);
 assert.match(cashFlowMigration,/closing_cash/);
 assert.match(cashFlowMigration,/reconciled/);
 assert.match(cashFlowMigration,/main_workspace_set_account_cash_flow_activity/);
});

test("Cash flow integration covers operating, investing, financing, unclassified and account mapping",()=>{
 assert.match(cashFlowIntegration,/operating/);
 assert.match(cashFlowIntegration,/investing/);
 assert.match(cashFlowIntegration,/financing/);
 assert.match(cashFlowIntegration,/classification_complete/);
 assert.match(cashFlowIntegration,/cash_account_must_be_asset/);
 assert.match(panel,/main_workspace_cash_flow_statement/);
 assert.match(panel,/Chart-of-accounts cash-flow mapping/);
});
