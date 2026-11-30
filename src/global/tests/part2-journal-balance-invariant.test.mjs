import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261130220000_part2_journal_balance_invariant.sql", import.meta.url),
  "utf8",
);

test("posted journals have a deferred database-level balance invariant", () => {
  assert.match(migration, /create or replace function global\.assert_posted_journal_balanced/);
  assert.match(migration, /create constraint trigger global_journal_entries_balance_check/);
  assert.match(migration, /create constraint trigger global_journal_lines_balance_check/);
  assert.match(migration, /deferrable initially deferred/);
  assert.match(migration, /v_debits <> v_credits/);
  assert.match(migration, /v_line_count < 2/);
});

test("committed posted journals cannot receive later lines", () => {
  assert.match(migration, /create or replace function global\.guard_posted_journal_line_insert/);
  assert.match(migration, /before insert on global\.journal_entry_lines/);
  assert.match(migration, /v_created_at <> transaction_timestamp\(\)/);
  assert.match(migration, /posted_journal_is_closed_to_new_lines/);
});
