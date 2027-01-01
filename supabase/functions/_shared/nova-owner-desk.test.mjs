import test from "node:test";
import assert from "node:assert/strict";
import {deskIntent,runDesk} from "./nova-owner-desk.mjs";
test("review routes are read only",()=>{
 assert.equal(deskIntent("Pura business check karo"),"hi");
 for(const message of ["run owner review and pay","approve all","send full business review"])assert.equal(deskIntent(message),null);
});
for(const country of ["IN","GB","US","CA","SG","AE","AU"])test(country+" review isolates failed services and uses only active workspace",async()=>{
 const calls=[];
 const reader={from(table){return {select(){return this},eq(k,v){if(k==="workspace_id")calls.push(v);return this},gte(){return this},lte(){return this},neq(){return this},then(ok){ok({count:3})}}},
 async rpc(name,args){
   calls.push(args.p_workspace_id||args.p_workspace||args.w);
   if(name==="nova_owner_round")throw Error("denied");
   if(name==="main_workspace_pipeline_report")return {data:{deals:[{kind:"open",expected_close:"2020-01-01",name:"hidden"}]}};
   return {data:{retrying:2,needs_review:1}};
 }};
 const reply=await runDesk({reader,admin:null,workspaceId:"main",userId:"person",country,lang:"en"});
 assert.equal(calls.length,7);
 assert.ok(calls.every(w=>w==="main"));
 assert.match(reply,/past expected close 1/);
 assert.match(reply,/2 retrying/);
 assert.match(reply,/My open tasks · 3/);
 assert.doesNotMatch(reply,/hidden|denied/);
});
