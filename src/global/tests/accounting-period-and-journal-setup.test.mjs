import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const periodMigration = await readFile(new URL("../../../supabase/migrations/20261218260000_main_workspace_accounting_period_name_backfill.sql", import.meta.url), "utf8");
const stateMigration = await readFile(new URL("../../../supabase/migrations/20261218270000_main_workspace_accounting_period_state_alignment.sql", import.meta.url), "utf8");
const constraintMigration = await readFile(new URL("../../../supabase/migrations/20261218280000_main_workspace_accounting_period_constraint_repair.sql", import.meta.url), "utf8");
const chartMigration = await readFile(new URL("../../../supabase/migrations/20261218290000_main_workspace_inline_chart_account_create.sql", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("accounting period schema is backfilled and supports open, closed and reopened states", () => {
  assert.match(periodMigration, /add column if not exists period_name text/);
  assert.match(periodMigration, /to_char\(period_start,'YYYY-MM'\)/);
  assert.match(periodMigration, /before insert or update of period_start,period_name/);
  assert.match(periodMigration, /'period_name',period_name/);
  assert.match(stateMigration, /add column if not exists created_by/);
  assert.match(stateMigration, /add column if not exists close_note/);
  assert.match(stateMigration, /status in \('open','closed','reopened'\)/);
  assert.match(constraintMigration, /period_start_month_check/);
  assert.match(constraintMigration, /period_end_month_check/);
});

test("journal entry selectors support inline account creation and period inputs are month-safe", () => {
  assert.match(chartMigration, /main_workspace_create_chart_account/);
  assert.match(chartMigration, /kind not in \('asset','liability','equity','revenue','expense'\)/);
  assert.match(page, /\+ Create/);
  assert.match(page, /Create and link to/);
  assert.match(page, /type="month"/);
  assert.match(page, /Balanced journal draft created/);
});
