import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261130000001_global_invoice_cost_snapshots_and_profit_analytics.sql", import.meta.url), "utf8");
const integration = readFileSync(new URL("../../../supabase/tests/global-nova-analytics.integration.sql", import.meta.url), "utf8");
const assistant = readFileSync(new URL("../../../supabase/functions/assistant-chat/index.ts", import.meta.url), "utf8");

test("invoice product cost is snapshotted at issue time and never backfilled from current cost", () => {
  assert.match(migration, /add column if not exists unit_cost_minor bigint/);
  assert.match(migration, /create or replace function global\.snapshot_invoice_item_product_cost/);
  assert.match(migration, /old\.unit_cost_minor is not null[\s\S]*?new\.unit_cost_minor:=old\.unit_cost_minor/);
  assert.match(migration, /v_invoice_status='draft' and not v_snapshot_mode/);
  assert.match(migration, /before update of status on global\.invoices/);
  assert.match(migration, /set_config\('plivex\.cost_snapshot','on',true\)/);
  assert.match(migration, /p\.purchase_cost_minor/);
  assert.match(migration, /v_product_cost>0/);
  assert.match(migration, /v_product_currency=v_invoice_currency/);
  assert.match(migration, /Historical invoice lines are not backfilled/);
});

test("gross-profit analytics is currency-separated and fails closed for missing cost or refunds", () => {
  assert.match(migration, /'gross_profit_estimate',v_gross_profit/);
  assert.match(migration, /'cost_of_goods_sold_minor'/);
  assert.match(migration, /'gross_profit_minor'/);
  assert.match(migration, /'incomplete_cost_snapshots'/);
  assert.match(migration, /'refunds_need_review'/);
  assert.match(migration, /x\.invoice_line_count=x\.costed_line_count/);
  assert.match(migration, /x\.refunded_invoice_count=0/);
  assert.match(migration, /'cost_basis','product_purchase_cost_snapshot'/);
  assert.match(migration, /select coalesce\\(b\\.base_currency_code,b\\.currency_code\\) from global\\.purchase_bills b/);
  assert.match(migration, /'expected_payables_minor'/);
});

test("integration fixture verifies immutable old cost, issue-time cost, and incomplete-cost reporting", () => {
  assert.match(integration, /Analytics item A1/);
  assert.match(integration, /Analytics item A3/);
  assert.match(integration, /UPDATE global\.products SET purchase_cost_minor=2000/);
  assert.match(integration, /UPDATE global\.invoices SET status='issued'/);
  assert.match(integration, /cost_of_goods_sold_minor'<>'5000'/);
  assert.match(integration, /gross_profit_minor'<>'13000'/);
  assert.match(integration, /incomplete_cost_snapshots/);
});

test("Nova receives the explicit gross-profit estimate and its coverage caveat", () => {
  assert.match(assistant, /gross_profit_estimate: globalAnalytics\?\.gross_profit_estimate \|\| null/);
  assert.match(assistant, /invoice-time product purchase-cost snapshots/);
  assert.match(assistant, /gross_profit_estimate_unavailable:/);
  assert.match(assistant, /posted purchase-bill due dates/);
});
