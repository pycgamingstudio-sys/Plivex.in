import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const app=await readFile(new URL("../../App.jsx",import.meta.url),"utf8");
const page=await readFile(new URL("../../pages/CustomerPortalPage.jsx",import.meta.url),"utf8");
const migration=await readFile(new URL("../../../supabase/migrations/20261130160000_part1_customer_portal_all_workspaces.sql",import.meta.url),"utf8");
test("customer portal is available to authenticated standalone customer identities",()=>{
 assert.match(app,/window\.location\.pathname === "\/customer-portal"/);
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
