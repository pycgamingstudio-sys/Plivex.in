import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129080000_stage2_purchase_returns.sql", import.meta.url), "utf8");
const edge = await readFile(new URL("../../../supabase/functions/global-part4/index.ts", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/global/GlobalPart4Panel.jsx", import.meta.url), "utf8");

test("purchase returns are workspace-scoped, retry-safe and payload-bound", () => {
  assert.match(migration, /unique \(workspace_id,idempotency_key\)/i);
  assert.match(migration, /request_fingerprint/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /idempotency_conflict/);
  assert.match(migration, /status='active'/);
  assert.match(migration, /v_role not in \('owner','admin','manager'\)/);
});

test("purchase return quantity cannot exceed received quantity net of prior issued returns", () => {
  assert.match(migration, /sum\(ri\.quantity\)/i);
  assert.match(migration, /v_previously_returned\+v_qty>v_receipt_item\.quantity/);
  assert.match(migration, /for update/);
  assert.match(migration, /insufficient_stock/);
  assert.match(migration, /select quantity into v_stock from global\.stock_levels[\s\S]*for update/);
  assert.match(migration, /if coalesce\(v_stock,0\)<v_qty then raise exception 'insufficient_stock'/);
  assert.match(migration, /if not found or v_batch\.quantity<v_qty then raise exception 'insufficient_batch_stock'/);
});

test("purchase return writes stock movements and immutable audit evidence", () => {
  assert.match(migration, /'purchase_return',-v_qty/);
  assert.match(migration, /'inventory\.purchase_return_created'/);
  assert.match(migration, /revoke all on function public\.global_part4_create_purchase_return[\s\S]*from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.global_part4_create_purchase_return[\s\S]*to service_role/i);
});

test("purchase return is exposed through validated API and procurement UI", () => {
  assert.match(edge, /operation === "create_purchase_return"/);
  assert.match(edge, /global_part4_create_purchase_return/);
  assert.match(panel, /operation: "create_purchase_return"/);
  assert.match(panel, /purchaseReturnKey/);
  assert.match(panel, /Supplier purchase return/);
});

test("purchase returns must retain the original purchase-order supplier identity", () => {
  assert.match(migration, /select currency_code,supplier_name into v_currency,v_po_supplier/);
  assert.match(migration, /lower\(btrim\(coalesce\(v_po_supplier,''\)\)\)<>lower\(v_supplier\)/);
  assert.match(edge, /supplier_mismatch: "The return supplier must match the supplier on the original purchase order\."/);
});
