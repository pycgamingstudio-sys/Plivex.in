import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../../../supabase/functions/assistant-chat/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../../supabase/migrations/20261123032824_main_workspace_custom_bi_and_cashflow_analytics.sql", import.meta.url), "utf8");
const salesMigration = readFileSync(new URL("../../../supabase/migrations/20261123034430_main_workspace_sales_analytics_exclude_void_invoices.sql", import.meta.url), "utf8");

test("Nova loads authenticated Main Workspace cash-flow and sales analytics only for finance requests", () => {
  assert.ok(chat.includes('supabase.rpc("main_workspace_cashflow_forecast"'));
  assert.ok(chat.includes('supabase.rpc("main_workspace_sales_analytics"'));
  assert.ok(chat.includes("needsGlobalFinanceContext && isGlobalWorkspace"));
  assert.ok(chat.includes("p_workspace_id: profile.workspace_id"));
  assert.ok(chat.includes("cashflow_forecast: cashflowForecast?.forecast || null"));
  assert.ok(chat.includes("cashflow_forecast_unavailable"));
  assert.ok(chat.includes("sales_analytics: salesAnalytics?.sales || null"));
  assert.ok(chat.includes("sales_analytics_unavailable"));
  assert.ok(chat.includes("financial_statements_unavailable: true"));
  assert.ok(chat.includes("cashflow_forecast_unavailable: true"));
  assert.ok(chat.includes("sales_analytics_unavailable: true"));
});

test("forecast keeps currency rows separate and states the rule-based calculation", () => {
  assert.ok(migration.includes("main_workspace_cashflow_forecast"));
  assert.ok(migration.includes("select distinct currency from public.invoices"));
  assert.ok(migration.includes("select distinct currency_code from public.expenses"));
  assert.ok(migration.includes("'expected_receivables'"));
  assert.ok(migration.includes("'projected_expenses'"));
  assert.ok(migration.includes("'projected_net'"));
  assert.ok(migration.includes("currencies are kept separate"));
});

test("sales analytics excludes void invoices and groups totals by month and currency", () => {
  assert.ok(migration.includes("main_workspace_sales_analytics"));
  assert.ok(salesMigration.includes("lower(status) not in ('cancelled','draft','void')"));
  assert.ok(salesMigration.includes("group by date_trunc('month',issue_date)::date,currency"));
  assert.ok(salesMigration.includes("'sales_total'"));
});

test("Nova distinguishes forecasts and invoice trends from posted-ledger statements and actual cash", () => {
  assert.ok(chat.includes("financial_statements"));
  assert.ok(chat.includes("posted accounting journal"));
  assert.ok(chat.includes("CASH-FLOW FORECAST"));
  assert.ok(chat.includes("never as actual cash flow, cash balance or a bank reconciliation"));
  assert.ok(chat.includes("forecast does not net partial receipts"));
  assert.ok(chat.includes("MAIN WORKSPACE SALES ANALYTICS"));
  assert.ok(chat.includes("invoice-issue totals, not collected cash or recognized accounting revenue"));
});
