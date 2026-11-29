import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../../../supabase/functions/assistant-chat/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../../supabase/migrations/20261129000300_global_workspace_nova_analytics.sql", import.meta.url), "utf8");

test("Nova loads full authenticated Global workspace analytics for finance and operations requests", () => {
  assert.ok(chat.includes('supabase.rpc("global_workspace_nova_analytics"'));
  assert.ok(chat.includes("needsGlobalOperationalAnalytics && isGlobalWorkspace"));
  assert.ok(chat.includes("p_workspace_id: profile.workspace_id"));
  assert.ok(chat.includes("cashflow_forecast: globalAnalytics?.cashflow_forecast || null"));
  assert.ok(chat.includes("sales_analytics: globalAnalytics?.sales?.monthly || null"));
  assert.ok(chat.includes("actual_cash_movements: globalAnalytics?.actual_cash_movements || null"));
  assert.ok(chat.includes("business_analytics_unavailable"));
  assert.ok(chat.includes("financial_statements_unavailable"));
  assert.doesNotMatch(chat, /rpc\("main_workspace_cashflow_forecast"|rpc\("main_workspace_sales_analytics"|rpc\("main_workspace_actual_cash_movements"/);
});

test("Global cash-flow forecast uses outstanding invoice balances and currency-separated expenses", () => {
  assert.ok(migration.includes("global_workspace_nova_analytics"));
  assert.ok(migration.includes("global.invoices"));
  assert.ok(migration.includes("global.expenses"));
  assert.ok(migration.includes("greatest(i.total_minor-i.amount_paid_minor,0)"));
  assert.ok(migration.includes("average_monthly_expenses_minor"));
  assert.ok(migration.includes("group by e.currency_code"));
  assert.ok(migration.includes("'projected_net_minor'"));
});

test("Global sales and expenses are full workspace aggregates grouped by month and currency", () => {
  assert.ok(migration.includes("group by date_trunc('month',i.issue_date)::date,i.currency_code"));
  assert.ok(migration.includes("group by date_trunc('month',e.expense_date)::date,e.currency_code"));
  assert.ok(migration.includes("'sales_minor'"));
  assert.ok(migration.includes("'expenses_minor'"));
  assert.ok(migration.includes("'invoice_record_count'"));
  assert.ok(migration.includes("'expense_record_count'"));
});

test("Nova distinguishes operational forecasts and imported bank movements from posted-ledger statements", () => {
  assert.ok(chat.includes("financial_statements"));
  assert.ok(chat.includes("posted accounting journal"));
  assert.ok(chat.includes("CASH-FLOW FORECAST"));
  assert.ok(chat.includes("trailing three-calendar-month average"));
  assert.ok(chat.includes("MAIN WORKSPACE SALES ANALYTICS"));
  assert.ok(chat.includes("invoice-issue totals, not collected cash or recognized accounting revenue"));
  assert.ok(chat.includes("imported bank statement movements"));
  assert.ok(migration.includes("not a live bank feed or a guarantee of the current bank balance"));
});
