import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129220000_stage2_purchase_receipt_cost_layers.sql", import.meta.url), "utf8");
const edge = await readFile(new URL("../../../supabase/functions/global-part4/index.ts", import.meta.url), "utf8");
const returns = await readFile(new URL("../../../supabase/migrations/20261129080000_stage2_purchase_returns.sql", import.meta.url), "utf8");

test("every received purchase line creates a cost layer, including lines without supplier batch numbers", () => {
  assert.ok(migration.includes("v_batch_number := nullif(btrim(v_item->>'batch_number'),'');"));
  assert.match(migration, /v_batch_number := 'AUTO-'/i);
  assert.match(migration, /insert into global\.inventory_batches/i);
  assert.match(migration, /v_po_item\.unit_cost_minor/);
  assert.match(migration, /global\.inventory_batches\.quantity\*global\.inventory_batches\.unit_cost_minor[\s\S]*excluded\.quantity\*excluded\.unit_cost_minor[\s\S]*nullif\(global\.inventory_batches\.quantity\+excluded\.quantity,0\)/i);
  assert.match(migration, /insert into global\.purchase_receipt_items[\s\S]*v_batch_number/);
});

test("cost-layer receipt keeps inventory balances and movement ledgers in sync", () => {
  assert.match(migration, /global\.warehouse_stock_levels[\s\S]*quantity=global\.warehouse_stock_levels\.quantity\+excluded\.quantity/i);
  assert.match(migration, /global\.stock_levels[\s\S]*quantity=global\.stock_levels\.quantity\+excluded\.quantity/i);
  assert.match(migration, /global\.warehouse_stock_movements[\s\S]*'purchase_receipt'/i);
  assert.match(migration, /global\.stock_movements[\s\S]*'receipt'/i);
  assert.match(migration, /quantity_received=quantity_received\+v_qty/);
});

test("cost-layer receive RPC is retry-safe, workspace-scoped and service-role-only", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /request_fingerprint/);
  assert.match(migration, /idempotency_conflict/);
  assert.match(migration, /workspace_id=p_workspace_id/);
  assert.match(migration, /v_role not in \('owner','admin','manager'\)/);
  assert.match(migration, /revoke all on function public\.global_part4_receive_purchase_order[\s\S]*from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.global_part4_receive_purchase_order[\s\S]*to service_role/i);
});

test("API dispatches receipt writes to the cost-layer RPC rather than the legacy generic mutator", () => {
  assert.match(edge, /body\.operation === "receive_purchase_order" \? "global_part4_receive_purchase_order"/);
  assert.match(edge, /"receive_purchase_order"\].includes\(body\.operation\)/);
});

test("generated batch identifiers are stored on receipt items so supplier returns reverse the same layer", () => {
  assert.match(returns, /if v_receipt_item\.batch_number is not null then/);
  assert.match(returns, /and product_id=v_receipt_item\.product_id and batch_number=v_receipt_item\.batch_number for update/);
  assert.match(returns, /update global\.inventory_batches set quantity=quantity-v_qty/);
});
