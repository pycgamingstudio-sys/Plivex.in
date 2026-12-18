import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const app=await readFile(new URL("../../App.jsx",import.meta.url),"utf8");
const page=await readFile(new URL("../../pages/CustomerPortalPage.jsx",import.meta.url),"utf8");
const migration=await readFile(new URL("../../../supabase/migrations/20261130160000_part1_customer_portal_all_workspaces.sql",import.meta.url),"utf8");
test("customer portal is available to authenticated standalone customer identities",()=>{
 assert.match(app,/pathname === "\/customer-portal"/);
 assert.match(app,/CustomerPortalPage/);
 assert.match(page,/global_customer_portal_list_all/);
});
test("customer portal can view documents across only explicitly mapped workspaces",()=>{
 assert.match(migration,/customer_portal_access/);
 assert.match(migration,/revoked_at is null/);
 assert.match(migration,/global_customer_portal_list\(a\.workspace_id\)/);
 assert.match(page,/No customer portal access/);
});
test("quotation decisions are sent through the scoped server RPC",()=>{
 assert.match(page,/global_customer_portal_respond_to_quotation/);
 assert.match(page,/accept/);assert.match(page,/reject/);
});


test("customer portal sends optional quotation decision notes to the audited RPC",()=>{
 assert.match(page,/p_message: message\.trim\(\) \|\| null/);
 assert.match(page,/Message to the business \(optional\)/);
 assert.match(page,/maxLength=\{2000\}/);
 assert.match(page,/quoteMessages\[quote\.id\] \|\| ""/);
});

test("customer portal displays outstanding invoice balance from stored minor-unit totals",()=>{
 assert.ok(page.includes("Outstanding</th>"));
 assert.match(page,/BigInt\(invoice\.total_minor/);
 assert.match(page,/BigInt\(invoice\.amount_paid_minor/);
});
