import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../assistant-chat/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../migrations/20261129000300_global_workspace_nova_analytics.sql", import.meta.url), "utf8");
const integration = readFileSync(new URL("../../tests/global-nova-analytics.integration.sql", import.meta.url), "utf8");

test("Nova reads complete Global aggregates instead of legacy public-table sample analytics", () => {
  assert.match(chat, /rpc\("global_workspace_nova_analytics"/);
  assert.match(chat, /cashflow_forecast: globalAnalytics\?\.cashflow_forecast/);
  assert.match(chat, /sales_analytics: globalAnalytics\?\.sales\?\.monthly/);
  assert.match(chat, /actual_cash_movements: globalAnalytics\?\.actual_cash_movements/);
  assert.match(chat, /purchase_bills_analytics: globalAnalytics\?\.purchase_bills/);
  assert.match(chat, /receivables_analytics: globalAnalytics\?\.receivables/);
  assert.match(chat, /inventory_analytics: globalAnalytics\?\.inventory/);
  assert.doesNotMatch(chat, /rpc\("main_workspace_sales_analytics"|rpc\("main_workspace_cashflow_forecast"|rpc\("main_workspace_actual_cash_movements"/);
});

test("analytics RPC is membership-gated and aggregates full tenant-scoped Global tables", () => {
  assert.match(migration, /global\.workspace_members/);
  assert.match(migration, /wm\.user_id=v_user and wm\.status='active'/);
  assert.match(migration, /v_role not in \('owner','admin','manager','accountant'\)/);
  for (const table of ["global.invoices","global.expenses","global.products","global.stock_levels","global.warehouse_stock_levels","global.inventory_batches","global.purchase_orders","global.purchase_order_items"]) {
    assert.ok(migration.includes(table), "Missing analytics source " + table);
  }
  assert.match(migration, /group by date_trunc\('month',i\.issue_date\)::date,i\.currency_code/);
  assert.match(migration, /group by date_trunc\('month',e\.expense_date\)::date,e\.currency_code/);
  assert.match(migration, /'low_stock_count',case when v_low_stock_threshold_count>0 then v_low_stock_count else null end/);
  assert.match(migration, /'actual_cash_movements_caveat'/);
  assert.match(migration, /Amounts remain separated by currency/);
  assert.match(migration, /global\.purchase_bills/);
  assert.match(migration, /\x27purchase_bills\x27,v_purchase_bills/);
  assert.match(migration, /\x27purchase_bill_count\x27/);
});

test("disposable SQL integration covers full aggregates, currency separation and cross-workspace denial", () => {
  assert.match(integration, /global_workspace_nova_analytics/);
  assert.match(integration, /cross-workspace access/);
  assert.match(integration, /low_stock_count/);
  assert.match(integration, /outstanding_value_minor/);
  assert.match(integration, /purchase_bills/);
  assert.match(integration, /overdue_bill_count/);
  assert.match(integration, /bank statement movements/);
});
