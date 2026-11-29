import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const sql = fs.readFileSync(
  new URL("../../../supabase/migrations/20261129060000_stage2_accounting_period_close.sql", import.meta.url),
  "utf8",
);

test("accounting periods are workspace-scoped and cannot overlap", () => {
  assert.ok(sql.includes("workspace_accounting_periods"));
  assert.ok(sql.includes("daterange(period_start,period_end,'[]') && daterange(p_period_start,p_period_end,'[]')"));
  assert.ok(sql.includes("pg_advisory_xact_lock"));
  assert.ok(sql.includes("has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role])"));
  assert.ok(sql.includes("revoke insert, update, delete on public.workspace_accounting_periods"));
});

test("period close blocks unreconciled statements, draft journals and pending approvals", () => {
  assert.ok(sql.includes("statement_start is null or statement_end is null"));
  assert.ok(sql.includes("coalesce(status,'')<>'reconciled'"));
  assert.ok(sql.includes("status='draft'"));
  assert.ok(sql.includes("status='pending'"));
  assert.ok(sql.includes("effective_date"));
  assert.ok(sql.includes("period_has_open_items"));
});

test("closed periods prevent writes across the full old and new accounting date ranges", () => {
  assert.ok(sql.includes("main_workspace_guard_closed_accounting_period"));
  assert.ok(sql.includes("guard_closed_period_journal_entries"));
  assert.ok(sql.includes("guard_closed_period_bank_imports"));
  assert.ok(sql.includes("daterange(new.statement_start,new.statement_end,'[]')"));
  assert.ok(sql.includes("v_old_range"));
  assert.ok(sql.includes("for share"));
  assert.ok(sql.includes("Undated statements cannot be assigned to a period"));
  assert.ok(sql.includes("accounting_period_closed"));
});

test("period lifecycle is audited and RPC execution is not public", () => {
  assert.ok(sql.includes("accounting.period_created"));
  assert.ok(sql.includes("accounting.period_closed"));
  assert.ok(sql.includes("revoke all on function public.main_workspace_close_accounting_period"));
  assert.ok(sql.includes("revoke all on function public.main_workspace_guard_closed_accounting_period() from public,anon,authenticated"));
});

test("pending approval effective dates are validated and compared as dates", () => {
  assert.ok(sql.includes("'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'"));
  assert.match(sql, /\(payload->>'effective_date'\)::date/);
  assert.match(sql, /end between v_period\.period_start and v_period\.period_end/);
});

test("period close migration contains one transaction boundary and a complete open-item guard", () => {
  assert.equal((sql.match(/\\bcommit;/gi)||[]).length,1);
  assert.ok(sql.includes("if v_unreconciled>0 or v_draft>0 or v_pending>0 then"));
  assert.ok(sql.includes("end between v_period.period_start and v_period.period_end;"));
});
