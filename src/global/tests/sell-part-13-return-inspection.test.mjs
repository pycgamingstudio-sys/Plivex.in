import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218110000_sell_part_13_return_inspection_replacements.sql", import.meta.url), "utf8");
const portal = readFileSync(new URL("../../../src/components/workspace/CustomerReturnStatus.jsx", import.meta.url), "utf8");
const portalPage = readFileSync(new URL("../../../src/pages/CustomerPortalPage.jsx", import.meta.url), "utf8");
const component = readFileSync(new URL("../../components/workspace/WorkspaceFulfilment.jsx", import.meta.url), "utf8");

test("customer return persists per-line evidence linked to the issued credit note return", () => {
  assert.match(migration, /create table if not exists public\.sales_fulfilment_return_lines/);
  assert.match(migration, /insert into public\.sales_fulfilment_return_lines\(workspace_id,return_id,fulfilment_id,fulfilment_line_id,stock_id,returned_quantity\)/);
  assert.match(migration, /unique\(workspace_id,return_id,fulfilment_line_id\)/);
  assert.match(migration, /credit_note_id/);
  assert.match(migration, /rma_number text/);
  assert.match(migration, /sales_fulfilment_returns_rma_number_uidx/);
  assert.match(migration, /immutable audit payload/);
  assert.match(migration, /e\.metadata->>'return_id'=r\.id::text/);
  assert.match(migration, /on conflict\(workspace_id,return_id,fulfilment_line_id\) do nothing/);
});

test("inspection requires exact quantity reconciliation and records saleable, quarantine and write-off", () => {
  assert.match(migration, /main_workspace_inspect_fulfilment_return_line/);
  assert.match(migration, /v_total<>v_line\.returned_quantity/);
  assert.match(migration, /return_line_already_inspected/);
  assert.match(migration, /saleable_quantity/);
  assert.match(migration, /quarantine_quantity/);
  assert.match(migration, /write_off_quantity/);
  assert.match(migration, /main_workspace_reserve_stock/);
  assert.match(migration, /main_workspace_post_inventory_movement/);
  assert.match(migration, /insufficient_unreserved_return_stock/);
});

test("replacement fulfilment is unique per return, waits for inspection and remains linked to the source invoice", () => {
  assert.match(migration, /main_workspace_create_return_replacement/);
  assert.match(migration, /unique\(workspace_id,return_id\)/);
  assert.match(migration, /return_inspection_incomplete/);
  assert.match(migration, /invalid_replacement_lines/);
  assert.match(migration, /replacement_exceeds_returned_quantity/);
  assert.match(migration, /sum\(returned_quantity\)/);
  assert.match(migration, /v_note\.invoice_id/);
  assert.match(migration, /main_workspace_create_fulfilment/);
  assert.match(migration, /fulfilment\.return_replacement_created/);
});

test("new return data is workspace-scoped and inaccessible by direct client table access", () => {
  assert.match(migration, /alter table public\.sales_fulfilment_return_lines enable row level security/);
  assert.match(migration, /alter table public\.sales_return_line_inspections enable row level security/);
  assert.match(migration, /alter table public\.sales_return_replacements enable row level security/);
  assert.match(migration, /using\(false\) with check\(false\)/);
});

test("return and inspection mutations are permission-gated and auditable", () => {
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role,'storekeeper'::app_role\]\)/);
  assert.match(migration, /fulfilment\.return_inspected/);
  assert.match(migration, /fulfilment\.return_replacement_created/);
});

test("fulfilment UI loads RMA records and exposes inspection and replacement actions", () => {
  assert.match(component, /main_workspace_list_fulfilment_returns/);
  assert.match(component, /main_workspace_inspect_fulfilment_return_line/);
  assert.match(component, /main_workspace_create_return_replacement/);
  assert.match(component, /returnRecord\.rma_number/);
});

test("Part 13 migration is a single valid transaction with guarded legacy backfill", () => {
  assert.equal(migration.split("commit;").length - 1, 1);
  assert.equal(migration.split("create or replace function public.main_workspace_record_fulfilment_return").length - 1, 1);
  assert.equal(migration.split("create or replace function public.main_workspace_inspect_fulfilment_return_line").length - 1, 1);
  assert.equal(migration.split("create or replace function public.main_workspace_create_return_replacement").length - 1, 1);
  assert.ok(migration.includes("~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'"));
  assert.ok(migration.includes("and (x.value->>'quantity')::numeric<=l.delivered_quantity"));
  assert.ok(migration.includes("on conflict(workspace_id,return_id,fulfilment_line_id) do nothing"));
});

test("replacement idempotency rejects a different key or changed request payload", () => {
  assert.ok(migration.includes("v_existing.idempotency_key<>p_idempotency_key or v_existing.request_fingerprint<>v_fingerprint"));
});

test("verified customer portal can view only its own RMA and inspection status", () => {
  assert.ok(migration.includes("global_customer_portal_list_sales_returns"));
  assert.ok(migration.includes("a.workspace_id=p_workspace_id and a.user_id=v_user and a.revoked_at is null"));
  assert.ok(migration.includes("i.client_id=v_client"));
  assert.ok(portal.includes("global_customer_portal_list_sales_returns"));
  assert.ok(portalPage.includes("CustomerReturnStatus"));
});
