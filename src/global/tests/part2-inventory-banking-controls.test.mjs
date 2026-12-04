import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const inventory = readFileSync(new URL("../../../supabase/migrations/20261130240000_part2_main_workspace_inventory_controls.sql", import.meta.url), "utf8");
const banking = readFileSync(new URL("../../../supabase/migrations/20261130241000_part2_bank_statement_source_audit.sql", import.meta.url), "utf8");
const ui = readFileSync(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("Main Workspace stock quantity changes are captured in an append-only ledger", () => {
  assert.match(inventory, /create table if not exists public\.inventory_stock_movements/);
  assert.match(inventory, /after insert or update of quantity on public\.stock/);
  assert.match(inventory, /capture_main_workspace_stock_movement/);
  assert.match(inventory, /create or replace view public\.inventory_stock_on_hand/);
  assert.match(inventory, /before insert or update of quantity on public\.stock/);
  assert.match(inventory, /negative_stock_not_enabled/);
});

test("stock reservations do not mutate on-hand stock and are idempotent", () => {
  assert.match(inventory, /create table if not exists public\.inventory_stock_reservations/);
  assert.match(inventory, /main_workspace_reserve_stock/);
  assert.match(inventory, /insufficient_available_stock/);
  assert.match(inventory, /idempotency_conflict/);
  assert.match(inventory, /main_workspace_release_stock_reservation/);
});

test("physical stock counts require submit and manager approval before adjustment", () => {
  assert.match(inventory, /create table if not exists public\.inventory_stock_counts/);
  assert.match(inventory, /main_workspace_submit_stock_count/);
  assert.match(inventory, /main_workspace_approve_stock_count/);
  assert.match(inventory, /stock_count_adjustment/);
  assert.match(inventory, /approval_reason_required/);
});

test("batch quality and expiry holds block normal serial allocation and dispatch", () => {
  assert.match(inventory, /create table if not exists public\.inventory_batch_controls/);
  assert.match(inventory, /quarantined','recalled','quality_rejected/);
  assert.match(inventory, /new\.status not in \('in_stock','reserved','sold'\)/);
  assert.match(inventory, /batch_not_allocatable_quality_or_expiry_hold/);
});

test("bank imports retain source metadata, raw rejected rows and private source files", () => {
  assert.match(banking, /source_file_sha256/);
  assert.match(banking, /bank_statement_import_rejections/);
  assert.match(banking, /insert into storage\.buckets/);
  assert.match(banking, /main_workspace_import_bank_statement_with_report/);
  assert.match(banking, /source_statement_file_missing/);
  assert.match(banking, /accepted_count/);
  assert.match(banking, /duplicate_count/);
  assert.match(banking, /rejected_count/);
  assert.match(banking, /review_required_count/);
});

test("bank statement source uploads are private and workspace-scoped", () => {
  assert.match(banking, /values\('bank-statements','bank-statements',false/);
  assert.match(banking, /storage\.foldername\(name\)\)\[1\]/);
  assert.match(banking, /public\.has_ws_role/);
  assert.match(ui, /main_workspace_import_bank_statement_with_report/);
  assert.match(ui, /supabase\.storage\.from\("bank-statements"\)\.upload/);
  assert.match(ui, /p_rejected_rows:preview\.errors/);
});
