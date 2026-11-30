import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../../../supabase/migrations/20261130100000_part1_procurement_three_way_match.sql", import.meta.url), "utf8");

test("procurement matching is additive and scoped to linked bills", () => {
  assert.match(sql, /purchase_bill_order_links/);
  assert.match(sql, /workspace_id,purchase_bill_id/);
  assert.match(sql, /global\.purchase_orders/);
  assert.match(sql, /quantity_received/);
  assert.match(sql, /new\.status='posted'/);
  assert.match(sql, /three_way_match_failed/);
});

test("tolerances and overrides are controlled and audited", () => {
  assert.match(sql, /quantity_tolerance between 0 and 100/);
  assert.match(sql, /price_tolerance_bps between 0 and 10000/);
  assert.match(sql, /v_role not in \('owner','admin'\)/);
  assert.match(sql, /length\(btrim\(p_reason\)\) not between 10 and 1000/);
  assert.match(sql, /purchase_bill_match_reviews/);
});

test("legacy unlinked bills remain outside the new posting gate", () => {
  assert.match(sql, /if found then[\s\S]*?three_way_supplier_mismatch/);
  assert.match(sql, /revoke all on function public\.global_link_purchase_bill_to_order/);
});
