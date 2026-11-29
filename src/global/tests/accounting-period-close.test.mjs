import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const sql = fs.readFileSync(
  new URL("../../../supabase/migrations/20261129060000_stage2_accounting_period_close.sql", import.meta.url),
  "utf8",
);

test("accounting periods are workspace-scoped and cannot overlap", () => {
  assert.match(sql, /workspace_accounting_periods/);
  assert.match(sql, /daterange\\(period_start,period_end,'\\[\\]'\\) && daterange\\(p_period_start,p_period_end,'\\[\\]'\\)/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /has_ws_role\\(p_workspace_id,array\\['admin'::app_role,'accountant'::app_role\\]\\)/);
  assert.match(sql, /revoke insert, update, delete on public\\.workspace_accounting_periods/);
});

test("period close blocks unreconciled statements, draft journals and pending approvals", () => {
  assert.match(sql, /statement_start is null or statement_end is null/);
  assert.match(sql, /coalesce\\(status,''\\)<>'reconciled'/);
  assert.match(sql, /status='draft'/);
  assert.match(sql, /status='pending'/);
  assert.match(sql, /effective_date/);
  assert.match(sql, /period_has_open_items/);
});

test("closed periods prevent writes across the full old and new accounting date ranges", () => {
  assert.match(sql, /main_workspace_guard_closed_accounting_period/);
  assert.match(sql, /guard_closed_period_journal_entries/);
  assert.match(sql, /guard_closed_period_bank_imports/);
  assert.match(sql, /daterange\\(new\\.statement_start,new\\.statement_end,'\\[\\]'\\)/);
  assert.match(sql, /v_old_range/);
  assert.match(sql, /Undated statements cannot be assigned to a period/);
  assert.match(sql, /for share/);
  assert.match(sql, /accounting_period_closed/);
});

test("period lifecycle is audited and RPC execution is not public", () => {
  assert.match(sql, /accounting\\.period_created/);
  assert.match(sql, /accounting\\.period_closed/);
  assert.match(sql, /revoke all on function public\\.main_workspace_close_accounting_period/);
  assert.match(sql, /revoke all on function public\\.main_workspace_guard_closed_accounting_period\\(\\) from public,anon,authenticated/);
});
