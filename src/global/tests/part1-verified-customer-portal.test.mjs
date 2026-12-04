import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sql=await readFile(new URL("../../../supabase/migrations/20261130120000_part1_verified_customer_portal.sql",import.meta.url),"utf8");
test("portal grants require verified email matching the customer record",()=>{
 assert.match(sql,/email_confirmed_at/);assert.match(sql,/verified_customer_identity_mismatch/);
 assert.match(sql,/v_email<>lower\(trim\(v_client\.email\)\)/);
 assert.match(sql,/v_role not in \('owner','admin'\)/);
});
test("portal exposes only mapped customer's issued documents",()=>{
 assert.match(sql,/i\.client_id=v_client_id/);assert.match(sql,/q\.client_id=v_client_id/);
 assert.match(sql,/i\.status in \('issued','partially_paid','paid','overdue'\)/);
 assert.match(sql,/q\.status in \('sent','accepted','rejected','expired'\)/);
 assert.match(sql,/customer_access_not_granted/);
});
test("quotation response is authenticated, scoped, and audited",()=>{
 assert.match(sql,/for update/);assert.match(sql,/v_quote\.status<>'sent'/);
 assert.match(sql,/customer_portal_events/);assert.match(sql,/quotation_accepted/);
 assert.match(sql,/quotation_rejected/);
});
