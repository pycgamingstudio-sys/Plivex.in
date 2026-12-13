import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130190000_part1_supplier_payment_destination_approval.sql",import.meta.url),"utf8");
test("supplier payout destinations store only opaque vault/provider references",()=>{
 assert.match(sql,/destination_ref text not null/);
 assert.match(sql,/vault\|provider/);
 assert.match(sql,/masked_account/);
 assert.match(sql,/raw bank account numbers are not stored/);
});
test("bank destination changes require step-up and independent approval",()=>{
 assert.match(sql,/auth\.jwt\(\)->>'aal'/);assert.match(sql,/aal2/);
 assert.match(sql,/independent_approver_required/);assert.match(sql,/requested_by=v_user/);
});
test("only approved destinations can be resolved for payments",()=>{
 assert.match(sql,/status='active'/);assert.match(sql,/approved_destination_not_found/);
 assert.match(sql,/to service_role/);
});
