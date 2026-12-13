import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../migrations/20261129000101_nova_actual_cash_movement_analytics.sql", import.meta.url), "utf8");
const chat = readFileSync(new URL("../functions/assistant-chat/index.ts", import.meta.url), "utf8");

test("actual cash movement analytics is role-gated and workspace-scoped", () => {
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role,'accountant'::app_role\]\)/);
  assert.match(migration, /t\.workspace_id=p_workspace_id/);
  assert.match(migration, /join public\.bank_statement_imports/);
  assert.match(migration, /join public\.workspace_bank_accounts/);
  assert.match(migration, /t\.status<>'excluded'/);
});

test("actual bank cash movements are currency-separated and distinguish unmatched rows", () => {
  assert.match(migration, /group by date_trunc\('month',t\.transaction_date\)::date,t\.currency_code/);
  assert.match(migration, /'actual_credits'/);
  assert.match(migration, /'actual_debits'/);
  assert.match(migration, /'net_movement'/);
  assert.match(migration, /'unmatched_count'/);
  assert.match(migration, /not a live bank feed/);
});

test("Nova loads actual bank movements independently of its forecast and reports unavailable data", () => {
  assert.match(chat, /rpc\("global_workspace_nova_analytics"/);
  assert.doesNotMatch(chat, /main_workspace_actual_cash_movements/);
  assert.match(chat, /actual_cash_movements/);
  assert.match(chat, /actual_cash_movements_unavailable/);
});
