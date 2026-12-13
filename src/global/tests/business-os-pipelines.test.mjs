import test from "node:test";
import assert from "node:assert/strict";
import {pipelineIntent,pipelineReply} from "../../../supabase/functions/_shared/assistant-pipeline-tools.mjs";
test("pipeline advice uses reported probabilities, currencies and missed dates",()=>{
  const report={deals:[{name:"Late",kind:"open",expected_close:"2026-01-01",probability:20},{name:"Likely",kind:"open",probability:80},{name:"Lost",kind:"lost",probability:0}],currencies:[{currency_code:"INR",weighted:108,deals:3}]};
  assert.equal(pipelineIntent("Summarize pipeline."),"summarize_pipeline");
  assert.equal(pipelineIntent("Assign all deals"),null);
  assert.match(pipelineReply("which_deals_likely_to_close",report),/^Likely/);
  assert.match(pipelineReply("suggest_next_action",report,"2026-02-01"),/Late/);
  assert.match(pipelineReply("summarize_pipeline",report),/INR 108.00/);
});
