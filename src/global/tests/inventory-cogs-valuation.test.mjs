import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129230000_stage2_inventory_cogs_valuation.sql", import.meta.url), "utf8");
const stockIssue = await readFile(new URL("../../../supabase/migrations/202611160006_global_invoice_stock_atomicity.sql", import.meta.url), "utf8");
const replay = await readFile(new URL("../../../scripts/verify-migration-replay.mjs", import.meta.url), "utf8");

test("invoice stock allocations snapshot the cost from the exact consumed inventory batch", () => {
  assert.match(migration, /add column if not exists unit_cost_minor bigint/i);
  assert.match(migration, /add column if not exists extended_cost_minor bigint/i);
  assert.match(migration, /new\.batch_id is null[\s\S]*valuation_status := 'untracked'/i);
  assert.match(migration, /b\.id = new\.batch_id[\s\S]*b\.workspace_id = new\.workspace_id[\s\S]*b\.product_id = new\.product_id[\s\S]*b\.warehouse_id = new\.warehouse_id/i);
  assert.match(migration, /new\.extended_cost_minor := round\(new\.quantity \* v_unit_cost\)::bigint/i);
  assert.match(migration, /new\.valuation_status := 'valued'/i);
  assert.match(migration, /before insert on global\.invoice_stock_allocations/i);
});

test("batchless legacy stock remains explicitly untracked instead of inventing cost", () => {
  assert.match(migration, /new\.unit_cost_minor := null;[\s\S]*new\.extended_cost_minor := null;[\s\S]*new\.valuation_status := 'untracked'/i);
  assert.match(migration, /untracked_quantity/i);
  assert.match(migration, /where valuation_status = 'untracked'/i);
});

test("invoice stock valuation is currency-scoped and preserves workspace RLS through an invoker view", () => {
  assert.match(migration, /select coalesce\(i\.currency_code, w\.currency_code\)/i);
  assert.match(migration, /with \(security_invoker = true\)/i);
  assert.match(migration, /group by workspace_id, invoice_id, currency_code/i);
  assert.match(migration, /grant select on global\.invoice_stock_valuation to authenticated/i);
});

test("existing invoice issue path consumes dated batches and writes allocation rows atomically", () => {
  assert.match(stockIssue, /order by expires_on nulls last,created_at,id for update/i);
  assert.match(stockIssue, /insert into global\.invoice_stock_allocations[\s\S]*v_batch\.id,v_take/i);
  assert.match(stockIssue, /update global\.inventory_batches set quantity=quantity-v_take/i);
});

test("disposable migration replay asserts valuation view security and trigger privileges", () => {
  assert.match(replay, /invoice_stock_valuation/);
  assert.match(replay, /security_invoker=true/);
  assert.match(replay, /capture_invoice_stock_allocation_cost/);
});
