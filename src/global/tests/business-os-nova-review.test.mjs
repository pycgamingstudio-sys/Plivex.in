import test from "node:test";
import assert from "node:assert/strict";
import {businessReviewIntent,businessReview} from "../../../supabase/functions/_shared/assistant-business-review.mjs";
test("Nova previews a multi-step review in Hinglish without querying records",async()=>{
 const output=await businessReview({from(){throw Error("Queries are reserved for the run command");}},"workspace","user",businessReviewIntent("Business review dikhao"));
 assert.match(output,/1\. Mere open tasks/);
 assert.match(output,/4\. Review ke liye import/);
 assert.equal(businessReviewIntent("Pay this payroll"),null);
});
test("Nova reports scoped counts and marks a failed lookup unavailable",async()=>{
 const calls=[];
 const client={from(table){const error=table==="workspace_import_batches"?Error("denied"):null;return {select(){return this;},eq(key,value){calls.push([table,key,value]);return this;},neq(){return this;},gte(){return this;},lte(){return this;},then(resolve){return Promise.resolve({count:2,error}).then(resolve);}};}};
 const output=await businessReview(client,"workspace","user",businessReviewIntent("Run business review"));
 assert.equal(calls.filter(([,k,v])=>k==="workspace_id"&&v==="workspace").length,4);
 assert.match(output,/My open tasks · 2/);
 assert.match(output,/Import batches waiting for review · unavailable/);
});
