import test from "node:test";
import assert from "node:assert/strict";
import {contractIntent,contractReply} from "../../../supabase/functions/_shared/assistant-contract-tools.mjs";
test("Nova contract commands only request a draft, a summary or renewal dates",()=>{
  const id="eeeeeeee-0000-4000-8000-000000000001";
  assert.deepEqual(contractIntent("Draft contract from template "+id),{tool:"draft_contract_from_template",id});
  assert.deepEqual(contractIntent("Summarize contract "+id),{tool:"summarize_contract",id});
  assert.deepEqual(contractIntent("Flag expiring contracts"),{tool:"flag_expiring"});
  assert.equal(contractIntent("Sign contract "+id),null);
});
test("Contract drafts require a workspace and a visible template",async()=>{
  const intent={tool:"draft_contract_from_template",id:"template"};
  assert.match(await contractReply(null,null,intent),/could not find/);
  const calls=[];
  const query={select(){return this;},eq(field,value){calls.push([field,value]);return this;},maybeSingle(){return {data:{title:"Delivery",body:"By Friday."}};}};
  const result=await contractReply({from(table){assert.equal(table,"workspace_contract_templates");return query;}},"business-A",intent);
  assert.deepEqual(calls,[["workspace_id","business-A"],["id","template"]]);assert.match(result,/Draft for your review/);
});
