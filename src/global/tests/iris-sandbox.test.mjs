import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { createIrisSandboxClient, irisAcknowledgement, irisSandboxCodec } from "../../../scripts/iris-sandbox-client.mjs";

const gstin="27ABCDE1234F1Z5";
const invoice={SellerDtls:{Gstin:gstin},DocDtls:{Typ:"INV",No:"TEST-1",Dt:"01/12/2026"},EwbDtls:{Distance:15}};
const ack={Irn:"abc123".repeat(10)+"aabb",AckNo:123456789012345,AckDt:"2026-12-01 08:00:00",EwbNo:111111111111,EwbDt:"2026-12-01 08:00:00"};
const createClient=(fetcher)=>createIrisSandboxClient({
  gstin,clientId:"test-client",clientSecret:"test-secret",username:"test-user",password:"test-password",fetcher,
  codec:{sealAuth:()=>"encrypted-auth",sessionKey:()=>"test-key",seal:()=>"encrypted-invoice",open:()=>ack},
});

test("IRIS sandbox adapter uses official auth and combined IRN/e-way operations",async()=>{
  const trace=[];
  const client=createClient(async(url,options)=>{
    trace.push([new URL(url).origin,new URL(url).pathname,JSON.parse(options.body),options.headers.AuthToken??null]);
    return trace.length===1
      ?Response.json({Status:1,Data:{AuthToken:"test-token",Sek:"encrypted-key"}})
      :Response.json({Status:1,data:"encrypted-response"});
  });
  assert.equal((await client.generateInvoice(invoice,true)).ewayBill,"111111111111");
  assert.deepEqual(trace,[
    ["https://api.sandbox.core.irisirp.com","/eivital/v1.04/auth",{Data:"encrypted-auth"},null],
    ["https://api.sandbox.core.irisirp.com","/eicore/v1.03/Invoice/ewb",{Data:"encrypted-invoice"},"test-token"],
  ]);
  await assert.rejects(client.generateInvoice({...invoice,SellerDtls:{Gstin:"09ABCDE1234F1Z5"}}),/configured sandbox GSTIN/);
  assert.throws(()=>irisAcknowledgement({...ack,EwbNo:null},true),/complete acknowledgement/);
});

test("A provider rejection does not create an acknowledgement or retry automatically",async()=>{
  let calls=0;
  const client=createClient(async()=>{
    calls+=1;
    return calls===1?Response.json({Status:1,Data:{AuthToken:"token",Sek:"wrapped"}})
      :Response.json({Status:0,ErrorDetails:[{ErrorCode:"2150",ErrorMessage:"provider details"}]});
  });
  await assert.rejects(client.generateInvoice(invoice),/rejected the request \(2150\)/);
  assert.equal(calls,2);
});

test("IRIS codec wraps auth and can round-trip encrypted data with a session key",()=>{
  const {publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
  const codec=irisSandboxCodec(publicKey);
  const key=randomBytes(32);
  assert.equal(Buffer.from(codec.sealAuth({UserName:"sandbox"}),"base64").length,256);
  assert.deepEqual(codec.open(codec.seal(invoice,key),key),invoice);
});
