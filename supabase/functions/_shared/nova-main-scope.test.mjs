import { novaMainScope } from "./nova-main-scope.mjs";
import test from "node:test";
import assert from "node:assert/strict";
test("Main Workspace ID survives an exact authorized accounting link only", async()=>{
  const row = { workspace_id:"main",legacy_global_workspace_id:"accounting" };
  const resolve = (data,error=null)=>novaMainScope({
    from(name){assert.equal(name,"workspace_settings");return this;},
    select(){return this;}, eq(k,v){assert.deepEqual([k,v],["workspace_id","main"]);return this;},
    maybeSingle(){return {data,error};}
  },"main","accounting");
  assert.equal(await resolve(row),"main");
  for (const invalid of [null,{}, {...row,workspace_id:"other"},{...row,legacy_global_workspace_id:"another"}])
    assert.equal(await resolve(invalid),null);
  assert.equal(await resolve(row,"denied"),null);
});
test("single-identity workspaces need no bridge", async()=>{
  for(const [a,b,w] of [["x","x","x"],["x",null,"x"],[null,"y","y"],[null,null,null]])
    assert.equal(await novaMainScope(null,a,b),w);
});

import { withDashboardCounts } from "./nova-main-scope.mjs";
import { appBrief } from "./nova-brief.mjs";
test("base-currency invoice counts supplement other currencies without inventing money",()=>{
  const dashboard={currency_code:"GBP",access:{invoices:true},pending_invoice_count:2,overdue_invoice_count:2};
  const context={business_analytics:{verified:true,ok:true},receivables_analytics:[
    {currency:"INR",overdue_invoice_count:2,overdue_minor:44840,outstanding_minor:44840}]};
  const merged=withDashboardCounts(context,dashboard);
  const reply=appBrief("daily brief",merged,{});
  assert.match(reply,/INR .*448.40/);
  assert.match(reply,/GBP .*Overdue 2/);
  assert.doesNotMatch(reply,/GBP .*0\.00/);
  assert.equal(withDashboardCounts(merged,dashboard),merged);
  assert.equal(withDashboardCounts(context,{...dashboard,access:{}}),context);
  assert.equal(withDashboardCounts(context,{...dashboard,overdue_invoice_count:3}),context);
});
