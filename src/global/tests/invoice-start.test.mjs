import test from "node:test";
import assert from "node:assert/strict";
import {clientIntent,verifiedClient,hasDraftContent} from "../../lib/invoiceStart.mjs";

const user={id:"person",workspace_id:"office"};
test("client handoff carries editable contact details but no financial or document state",()=>{
 const intent=clientIntent({name:" Elm ",company:"Retail",phone:"012345",email:"elm@example.test",gstin:"GST",address:"Road",
  id:"issued",quotationId:"Q",items:[{rate:55}],currency:"INR",total:55},user);
 assert.deepEqual(verifiedClient(intent,user),{name:"Elm",company:"Retail",phone:"012345",email:"elm@example.test",gstin:"GST",address:"Road"});
 assert.equal(clientIntent({name:" "},user),null);
});

test("another workspace, another user and missing identity cannot reuse an invoice handoff",()=>{
 const intent=clientIntent({name:"Elm"},user);
 for (const other of [null,{}, {...user,id:"peer"},{...user,workspace_id:"branch"}]) {
  assert.equal(verifiedClient(intent,other),null);
 }
});

test("protect partial invoice entries, quotations and issued invoices, but ignore business defaults",()=>{
 assert.equal(hasDraftContent({business:{name:"Shop"},items:[{rate:"",quantity:"",gstRate:18}]}),false);
 for(const draft of [{client:{name:"Elm"}},{id:"A"},{quotationId:"Q"},{items:[{rate:"187"}]},{items:[{quantity:"1"}]},{notes:"deliver tomorrow"},{dueDate:"2027-01-01"}]){
  assert.equal(hasDraftContent(draft),true);
 }
});
