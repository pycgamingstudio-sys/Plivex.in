import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261218250000_main_workspace_purchase_order_lifecycle.sql", import.meta.url), "utf8");
const receiveMigration = await readFile(new URL("../../../supabase/migrations/202611160004_india_part4_transactional_rpcs.sql", import.meta.url), "utf8");
const immutableMigration = await readFile(new URL("../../../supabase/migrations/20261130210000_part2_inventory_ledger_immutability.sql", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/dashboard/IndiaPart4Tab.jsx", import.meta.url), "utf8");

test("purchase orders move from draft to ordered and only receipt RPC advances received states", () => {
  assert.match(migration, /values\(v_workspace,btrim\(p_supplier_name\).*'draft'/s);
  assert.match(migration, /v_order\.status='draft' and p_status='ordered'/);
  assert.match(page, /india_part4_create_purchase_order_draft/);
  assert.match(page, /Mark ordered/);
  assert.match(page, /\["ordered","partially_received"\]/);
  assert.match(receiveMigration, /'partially_received'/);
  assert.match(receiveMigration, /'received'/);
});

test("goods receipt increments stock and writes immutable stock movement records", () => {
  assert.match(receiveMigration, /update public\.stock set purchase_cost=.*quantity=quantity\+v_qty/s);
  assert.match(receiveMigration, /insert into public\.stock_movements/);
  assert.match(immutableMigration, /stock_movements/);
  assert.match(immutableMigration, /before update or delete/);
});
