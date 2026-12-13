import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130150000_part1_procurement_supplier_identity.sql",import.meta.url),"utf8");
test("PO records retain canonical supplier identity while supporting legacy names",()=>{
 assert.match(sql,/add column if not exists supplier_id uuid/);
 assert.match(sql,/foreign key\(workspace_id,supplier_id\) references global\.suppliers/);
 assert.match(sql,/supplier_identity_mismatch/);
 assert.match(sql,/set supplier_id=v_bill\.supplier_id/);
});
test("supplier identity cannot be silently changed after linkage or receipt",()=>{
 assert.match(sql,/purchase_order_supplier_identity_immutable/);
 assert.match(sql,/old[.]supplier_id is not null and new[.]supplier_id is distinct from old[.]supplier_id/);
});
