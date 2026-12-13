import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261130230000_main_workspace_posted_journal_immutability.sql", import.meta.url),
  "utf8",
);

test("Main Workspace posted journals are checked by deferred database triggers", () => {
  assert.match(migration, /create constraint trigger main_workspace_posted_journal_balance_header/);
  assert.match(migration, /create constraint trigger main_workspace_posted_journal_balance_lines/);
  assert.match(migration, /deferrable initially deferred/);
  assert.match(migration, /v_debits <> v_credits/);
  assert.match(migration, /v_line_count < 2/);
});

test("Main Workspace drafts remain editable but posted journal headers and lines are immutable", () => {
  assert.match(migration, /old\.status = 'posted'/);
  assert.match(migration, /before update or delete on public\.journal_entries/);
  assert.match(migration, /before insert or update or delete on public\.journal_entry_lines/);
  assert.match(migration, /posted_journal_lines_are_immutable/);
  assert.match(migration, /posted_journal_is_immutable_use_reversal/);
});

test("workspace deletion remains the only permitted posted-ledger purge", () => {
  assert.match(migration, /not exists \(\s*select 1 from public\.workspace_settings w where w\.workspace_id = old\.workspace_id\s*\)/);
});
