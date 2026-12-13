import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130245000_part2_inventory_movement_posting.sql",import.meta.url),"utf8");
const ui=readFileSync(new URL("../../components/workspace/WorkspaceBankAccounting.jsx",import.meta.url),"utf8");
test("inventory movement API rejects a missing movement type",()=>{
 assert.match(migration,/p_movement_type is null or p_movement_type not in/);
});
test("bank source uploads set the MIME type from the selected statement format",()=>{
 assert.match(ui,/upload\(storagePath,file,\{upsert:true,contentType:isPdf\?"application\/pdf":"text\/csv"\}\)/);
});
