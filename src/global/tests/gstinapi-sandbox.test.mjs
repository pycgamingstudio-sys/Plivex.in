import test from "node:test";
import assert from "node:assert/strict";
import {sandboxCheck} from "../../../supabase/functions/_shared/tax/gstinapi-sandbox.mjs";
const sample="00AAAAA0000A1ZT";
const documents={
 einvoice:{SellerDtls:{Gstin:sample},DocDtls:{No:"S1"},ItemList:[{SlNo:"1"}]},
 eway:{fromGstin:sample,docNo:"S2",itemList:[{itemNo:1}]}
};
test("Only the free GSTIN is requested, with no upstream data retained",async()=>{
 const result=await sandboxCheck("lookup","test",null,async(url,req)=>{
  assert.equal(url,"https://www.gstinapi.in/v1/gstin/"+sample);
  assert.equal(req.method,"GET");assert.equal(req.headers["x-api-key"],"test");
  return Response.json({success:true,test:true,found:true,data:{name:"example"}});
 });
 assert.deepEqual(result,{test:true,sample});
});
for(const [kind,payload] of Object.entries(documents)){
 test(kind+" forces sandbox mode and rejects live-looking results",async()=>{
  const result=await sandboxCheck(kind,"test",payload,async(url,req)=>{
   const body=JSON.parse(req.body);
   assert.equal(req.redirect,"error");
   assert.equal(url,"https://www.gstinapi.in/v1/"+(kind==="eway"?"ewaybill":"einvoice"));
   assert.equal(body.test_mode,true);assert.equal(body.gstin,sample);
   assert.ok(body[kind==="eway"?"gstin_username":"einv_username"]);
   return Response.json({success:true,test_mode:true,irn:"TEST-111",ewaybill_no:"TEST-222"});
  });
  assert.equal(result.reference,kind==="eway"?"TEST-222":"TEST-111");
  await assert.rejects(sandboxCheck(kind,"test",payload,async()=>Response.json({success:true,test_mode:true,irn:"123",ewaybill_no:"123"})),/Unexpected/);
  await assert.rejects(sandboxCheck(kind,"test",{...payload,test_mode:false},()=>assert.fail()),/Invalid sample/);
 });
}

import {qaWorkspace,sampleDocument} from "../../../supabase/functions/_shared/tax/gstinapi-sandbox.mjs";
test("QA scope is derived from identity and accepts only fixed, non-filing samples",async()=>{
 for(const action of ["prepare_einvoice","configure_provider","create_tds_entry","list","test_lookup_extra"]){
   assert.equal(qaWorkspace("abc",{qa:true,action}),null);
 }
 for(const action of ["test_lookup","test_einvoice","test_eway"]){
   assert.equal(qaWorkspace("abc",{qa:true,action}),"WS-QA-IN-ABC");
   for(const extra of [{workspace_id:"other"},{payload:{}},{test_mode:false},{qa:false}]){
     assert.equal(qaWorkspace("abc",{qa:true,action,...extra}),null);
   }
   await sandboxCheck(action.slice(5),"fixture",sampleDocument(action),async(url,request)=>{
     if(request.body)assert.equal(JSON.parse(request.body).test_mode,true);
     else assert.ok(url.endsWith(sample));
     return Response.json({success:true,test:true,test_mode:true,irn:"TEST-1",ewaybill_no:"TEST-2"});
   });
 }
});
