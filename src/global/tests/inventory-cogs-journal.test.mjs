import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129240000_stage2_inventory_cogs_journal.sql", import.meta.url), "utf8");

test("COGS journals use the workspace's seeded inventory and COGS accounts", () => {
  assert.match(migration, /code = '1200'[\s\S]*account_type = 'asset'[\s\S]*normal_balance = 'debit'/i);
  assert.match(migration, /code = '5000'[\s\S]*account_type = 'expense'[\s\S]*normal_balance = 'debit'/i);
  assert.match(migration, /'inventory_cogs'/);
  assert.match(migration, /source_id[\s\S]*new\.invoice_id/);
});

test("COGS posting waits for complete valuation and never invents untracked cost", () => {
  assert.match(migration, /sum\(extended_cost_minor\) filter \(where valuation_status = 'valued'\)/i);
  assert.match(migration, /sum\(quantity\) filter \(where valuation_status = 'untracked'\)/i);
  assert.match(migration, /if coalesce\(v_untracked, 0\) > 0 or v_total_cost <= 0 then[\s\S]*return new/i);
});

test("COGS posting is deferred until invoice allocations are complete", () => {
  assert.match(migration, /create constraint trigger invoice_inventory_cogs_journal[\s\S]*deferrable initially deferred/i);
  assert.match(migration, /v_invoice\.status <> 'issued'/i);
});

test("COGS journal is balanced, currency-scoped and idempotent per invoice", () => {
  assert.match(migration, /v_currency <> v_workspace\.currency_code/i);
  assert.match(migration, /md5\('plivex:inventory-cogs:'/i);
  assert.match(migration, /request_fingerprint/);
  assert.match(migration, /debit_minor, credit_minor[\s\S]*v_total_cost, 0[\s\S]*0, v_total_cost/i);
  assert.match(migration, /pg_advisory_xact_lock/);
});

test("COGS trigger function is not directly executable by client roles", () => {
  assert.match(migration, /revoke all on function global\.post_invoice_inventory_cogs\(\) from public, anon, authenticated/i);
});
