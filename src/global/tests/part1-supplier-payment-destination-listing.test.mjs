import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130200000_part1_supplier_payment_destination_listing.sql",import.meta.url),"utf8");
const ui=await readFile(new URL("../../components/workspace/WorkspaceSupplierPortal.jsx",import.meta.url),"utf8");
test("supplier payout administration lists masked details but never vault references",()=>{
 assert.match(sql,/global_list_supplier_payment_destination_status/);
 assert.match(sql,/masked_account/);assert.match(sql,/bank_name/);
 assert.doesNotMatch(sql,/destination_ref/);
});
test("supplier payout list is workspace and role scoped",()=>{
 assert.match(sql,/workspace_id=p_workspace_id/);
 assert.match(sql,/v_role not in \('owner','admin','accountant'\)/);
 assert.match(sql,/status='pending'/);assert.match(sql,/status='active'/);
});
test("supplier payout UI enforces AAL2 backend workflow and two-person approval controls",()=>{
 assert.match(ui,/global_request_supplier_payment_destination/);
 assert.match(ui,/global_decide_supplier_payment_destination/);
 assert.match(ui,/vault:/);assert.match(ui,/MFA \+ 2-person approval/);
 assert.match(ui,/Approve change/);assert.match(ui,/Reject change/);
 assert.match(ui,/mfa\.challenge/);assert.match(ui,/mfa\.verify/);
});
