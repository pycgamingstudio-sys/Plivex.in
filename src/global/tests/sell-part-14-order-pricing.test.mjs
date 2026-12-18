import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218130000_sell_part_14_order_pricing_snapshots.sql", import.meta.url), "utf8");

test("sales order lines persist immutable commercial pricing evidence", () => {
  assert.match(migration, /add column if not exists price_list_id uuid/);
  assert.match(migration, /add column if not exists commercial_price_snapshot jsonb/);
  assert.match(migration, /sales_order_items_price_snapshot_immutable/);
  assert.match(migration, /sales_price_snapshot_immutable/);
  assert.match(migration, /references public\.sales_price_lists\(workspace_id,id\)/);
});

test("sales order creation resolves approved list pricing server-side and preserves manual pricing when no list matches", () => {
  assert.match(migration, /main_workspace_create_sales_order_unpriced/);
  assert.match(migration, /main_workspace_resolve_sales_price/);
  assert.match(migration, /jsonb_set\(v_item,'\{unit_price\}'/);
  assert.match(migration, /'source','price_list'/);
  assert.match(migration, /'source','manual'/);
  assert.match(migration, /price_list_id=nullif\(x\.value->'commercial_price_snapshot'/);
  assert.match(migration, /commercial_price_snapshot=x\.value->'commercial_price_snapshot'/);
});

test("idempotent order retries reuse the original snapshot after price-list changes", () => {
  assert.match(migration, /v_existing\.request_fingerprint is distinct from v_request_fingerprint/);
  assert.match(migration, /request_fingerprint=v_request_fingerprint/);
  assert.match(migration, /perform pg_advisory_xact_lock/);
  assert.match(migration, /'duplicate',true/);
});

test("pricing exceptions block order confirmation until an admin approves with an audit reason", () => {
  assert.match(migration, /pricing_approval_status='pending'/);
  assert.match(migration, /pricing_approval_required/);
  assert.match(migration, /main_workspace_approve_sales_pricing_exception/);
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role\]\)/);
  assert.match(migration, /sales_order\.pricing_exception_approved/);
});

test("sales document listing exposes pricing approval status and saved line snapshots", () => {
  assert.match(migration, /main_workspace_list_sales_documents_unpriced/);
  assert.match(migration, /commercial_price_snapshot/);
  assert.match(migration, /pricing_approval_status/);
});

test("legacy unpriced RPCs are not executable by authenticated clients", () => {
  assert.match(migration, /revoke all on function public\.main_workspace_create_sales_order_unpriced\(text,uuid,text,jsonb,date,text,uuid\) from public,anon,authenticated/);
  assert.match(migration, /revoke all on function public\.main_workspace_set_sales_document_status_unpriced\(text,text,uuid,text\) from public,anon,authenticated/);
});

test("commercial pricing migration does not modify tax calculations", () => {
  assert.doesNotMatch(migration, /alter table public\.(invoices|invoice_items|tax_rules)/i);
  assert.doesNotMatch(migration, /tax_rate\s*=/i);
});
