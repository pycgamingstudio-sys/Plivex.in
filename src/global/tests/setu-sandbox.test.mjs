import test from "node:test";
import assert from "node:assert/strict";
import { createSetuSandboxClient, previewSetuSandboxSession } from "../banking/setu-sandbox.mjs";

const id="b2329f47-0a6f-4131-adb5-9ef7b4c1ca6a";
const client=(fetcher)=>createSetuSandboxClient({accessToken:"sandbox-token",productId:"sandbox-product",fetcher});

test("Setu adapter requires active consent before it creates a data session",async()=>{
  const paths=[];
  const api=client(async(url, options)=>{
    assert.equal(options.headers.Authorization,"Bearer sandbox-token");
    assert.equal(options.headers["x-product-instance-id"],"sandbox-product");
    paths.push([url,options.method]);
    return Response.json({status:"REJECTED"});
  });
  assert.deepEqual(await api.createSession({consentId:id,from:"2026-04-01",to:"2026-04-30"}),{status:"REJECTED",id:null});
  assert.deepEqual(paths,[["https://fiu-sandbox.setu.co/v2/consents/"+id,"GET"]]);
});

test("Pending or partial sandbox sessions do not supply importable transactions",()=>{
  assert.deepEqual(previewSetuSandboxSession({status:"PENDING"}),{status:"PENDING",accounts:[]});
  assert.deepEqual(previewSetuSandboxSession({status:"PARTIAL",fips:[{}]}),{status:"PARTIAL",accounts:[]});
});

test("Setu completed sandbox accounts use normal CSV parsing and duplicate checks",()=>{
  const tx={transactionTimestamp:"2026-04-01T05:10:00+05:30",amount:"100.25",type:"CREDIT",narration:"UPI, sample",txnId:"ABC1"};
  const result=previewSetuSandboxSession({status:"COMPLETED",fips:[{accounts:[{data:{account:{
    type:"deposit",summary:{currency:"INR"},transactions:{transaction:[tx,tx,{...tx,type:"UNSUPPORTED"}]},
  }}}]}]});
  assert.equal(result.accounts[0].rows.length,1);
  assert.equal(result.accounts[0].rows[0].direction,"credit");
  assert.equal(result.accounts[0].rows[0].description,"UPI, sample");
  assert.equal(result.accounts[0].summary.duplicate,1);
  assert.equal(result.accounts[0].summary.rejected,1);
});

test("Operator can retry a failed read without creating a new data session",async()=>{
  let attempt=0;
  const api=client(async(url,options)=>{
    assert.equal(url,"https://fiu-sandbox.setu.co/v2/sessions/"+id);
    assert.equal(options.method,"GET");
    return ++attempt===1 ? new Response(null,{status:503}) : Response.json({status:"PENDING"});
  });
  await assert.rejects(api.previewSession(id),/HTTP 503/);
  assert.equal((await api.previewSession(id)).status,"PENDING");
});
