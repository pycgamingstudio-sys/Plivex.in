import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261218190000_main_workspace_warehouse_name_integrity.sql", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/dashboard/IndiaPart4Tab.jsx", import.meta.url), "utf8");

test("warehouse names are unique per workspace under a transaction lock", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /lower\(regexp_replace\(btrim\(w\.name\)/);
  assert.match(migration, /warehouse_name_already_exists/);
  assert.match(migration, /before insert or update of name,workspace_id on public\.warehouses/);
});

test("warehouse admin UI supports metadata/status editing and inline transfer destinations", () => {
  assert.match(page, /Edit warehouse details/);
  assert.match(page, /Warehouse address/);
  assert.match(page, /Active warehouse/);
  assert.match(page, /setShowInlineWarehouse/);
  assert.match(page, /Create and select destination/);
  assert.match(page, /SKU \/ item/);
  assert.match(page, /Quantity/);
  assert.match(page, /Status/);
});
