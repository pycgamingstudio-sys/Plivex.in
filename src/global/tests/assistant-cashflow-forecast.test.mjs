import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../../../supabase/functions/assistant-chat/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../../supabase/migrations/20261123032824_main_workspace_custom_bi_and_cashflow_analytics.sql", import.meta.url), "utf8");

test("Nova loads the authenticated Main Workspace cash-flow forecast only for finance requests", () => {
  assert.ok(chat.includes('supabase.rpc("main_workspace_cashflow_forecast"'));
  assert.ok(chat.includes("needsGlobalFinanceContext && isGlobalWorkspace"));
  assert.ok(chat.includes("p_workspace_id: profile.workspace_id"));
  assert.ok(chat.includes("cashflow_forecast: cashflowForecast?.forecast || null"));
  assert.ok(chat.includes("cashflow_forecast_unavailable"));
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

test("Nova distinguishes forecasts from posted-ledger statements and actual cash", () => {
  assert.ok(chat.includes("financial_statements"));
  assert.ok(chat.includes("posted accounting journal"));
  assert.ok(chat.includes("CASH-FLOW FORECAST"));
  assert.ok(chat.includes("never as actual cash flow, cash balance or a bank reconciliation"));
  assert.ok(chat.includes("forecast does not net partial receipts"));
});
