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
