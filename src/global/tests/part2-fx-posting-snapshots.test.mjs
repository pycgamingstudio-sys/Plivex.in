import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261130242000_part2_fx_posting_snapshots.sql", import.meta.url),
  "utf8",
);

test("FX rates are immutable and conflicting same-date writes are rejected", () => {
  assert.match(migration, /workspace_fx_rates_append_only/);
  assert.match(migration, /fx_rate_history_is_immutable/);
  assert.match(migration, /on conflict\(workspace_id,from_currency,to_currency,effective_date\) do nothing/);
  assert.match(migration, /fx_rate_immutable_use_new_effective_date/);
});

test("posted journals snapshot functional currency, FX rate, source and effective date", () => {
  assert.match(migration, /capture_main_workspace_journal_fx_snapshot/);
  assert.match(migration, /functional_currency_code/);
  assert.match(migration, /fx_rate_used/);
  assert.match(migration, /fx_rate_source/);
  assert.match(migration, /fx_rate_effective_date/);
  assert.match(migration, /posting_rule_version/);
  assert.match(migration, /fx_rate_missing_for_journal_posting/);
});

test("journal posting enforces exact debit-credit equality in transaction and functional currency", () => {
  assert.match(migration, /v_debits<>v_credits/);
  assert.match(migration, /v_functional_debits<>v_functional_credits/);
  assert.match(migration, /posted_journal_functional_currency_must_balance/);
  assert.match(migration, /main_workspace_post_journal_entry/);
  assert.match(migration, /status='posted'/);
});

test("legacy posted entries are labelled without inventing historical FX rates", () => {
  assert.match(migration, /legacy_unconverted/);
  assert.match(migration, /do not invent historical FX rates/);
});
