import test from "node:test";
import assert from "node:assert/strict";
import {TEST_REGISTRY,summarizeEvidence,COUNTRIES,PLANS} from "../../src/lib/owner/verificationRegistry.js";
test("country and plan coverage is explicit and untested is not healthy",()=>{
 assert.equal(COUNTRIES.length,7);assert.equal(PLANS.length,2);
 assert.equal(TEST_REGISTRY.filter(x=>x.id.startsWith("invoice:")).length,14);
 const empty=summarizeEvidence(TEST_REGISTRY,[]);
 assert.equal(empty.health,null);assert.equal(empty.coverage,0);
});
test("stale evidence and unknown test ids cannot inflate health",()=>{
 const now=Date.parse("2026-12-05T00:00:00Z");
 const r=summarizeEvidence(TEST_REGISTRY,[{id:"http:/",status:"passed",checkedAt:new Date(now-7200000).toISOString()},{id:"unknown",status:"passed",checkedAt:new Date(now).toISOString()}],now);
 assert.equal(r.passed,0);assert.equal(r.entries[0].status,"stale");
});
