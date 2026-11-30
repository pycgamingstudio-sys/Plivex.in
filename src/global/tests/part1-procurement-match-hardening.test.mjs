import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../../../supabase/migrations/20261130110001_part1_procurement_match_hardening.sql", import.meta.url), "utf8");

test("three-way matching uses receipt ledger as accepted quantity evidence", () => {
  assert.match(sql, /global\.purchase_receipt_items/);
  assert.match(sql, /global\.purchase_receipts/);
  assert.match(sql, /sum\(ri\.quantity\)/);
  assert.match(sql, /billed\.billed_qty/);
  assert.match(sql, /quantity_tolerance\/100\.0/);
});

test("three-way matching aggregates invoice lines and weighted PO price", () => {
  assert.match(sql, /group by bl\.product_id/);
  assert.match(sql, /sum\(poi\.quantity_ordered\*poi\.unit_cost_minor\)/);
  assert.match(sql, /price_tolerance_bps/);
});

test("duplicate posted supplier invoice numbers are blocked", () => {
  assert.match(sql, /guard_duplicate_posted_supplier_invoice/);
  assert.match(sql, /duplicate_supplier_invoice/);
  assert.match(sql, /other\.supplier_id=new\.supplier_id/);
  assert.match(sql, /other\.status in \('posted','partially_paid','paid'\)/);
});
