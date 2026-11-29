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

test("fully valued invoice allocations post one balanced immutable COGS journal", () => {
  assert.match(migration, /create constraint trigger invoice_inventory_cogs_journal[\s\S]*deferrable initially deferred/i);
  assert.match(migration, /v_invoice\.status <> 'issued'/i);
  assert.match(migration, /code = '1200'[\s\S]*account_type = 'asset'[\s\S]*normal_balance = 'debit'/i);
  assert.match(migration, /code = '5000'[\s\S]*account_type = 'expense'[\s\S]*normal_balance = 'debit'/i);
  assert.match(migration, /'inventory_cogs'/);
  assert.match(migration, /debit_minor, credit_minor[\s\S]*v_total_cost, 0[\s\S]*0, v_total_cost/i);
});

test("COGS is not under-posted when any allocation has untracked cost", () => {
  assert.match(migration, /sum\(quantity\) filter \(where valuation_status = 'untracked'\)/i);
  assert.match(migration, /if coalesce\(v_untracked, 0\) > 0 or v_total_cost <= 0 then return new/i);
});

test("disposable replay checks the deferred COGS trigger and server-only execution privilege", () => {
  assert.match(replay, /invoice_inventory_cogs_journal/);
  assert.match(replay, /post_invoice_inventory_cogs/);
  assert.match(replay, /tgdeferrable\s+AND\s+tginitdeferred/i);
  assert.match(replay, /has_function_privilege\('authenticated','global\.post_invoice_inventory_cogs\(\)','EXECUTE'\)/);
});

test("COGS posting is workspace-currency scoped and idempotent per invoice", () => {
  assert.ok(migration.includes("v_currency <> v_workspace.currency_code"));
  assert.ok(migration.includes("v_currency !~ '^[A-Z]{3}$' or v_currency <> v_workspace.currency_code"));
  assert.ok(migration.includes("md5('plivex:inventory-cogs:"));
  assert.ok(migration.includes("request_fingerprint"));
  assert.ok(migration.includes("position('source_type' in pg_get_constraintdef(oid))"));
  assert.ok(migration.includes("pg_advisory_xact_lock"));
  assert.ok(migration.includes("source_id is distinct from new.invoice_id"));
  assert.ok(migration.includes("revoke all on function global.post_invoice_inventory_cogs() from public, anon, authenticated"));
});
