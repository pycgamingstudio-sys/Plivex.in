import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWithFallback} from '../../../supabase/functions/_shared/assistant-model-router.mjs';

test('truncated Nova stream resets before a shorter complete fallback',async()=>{
  const body={system_instruction:{parts:[{text:'Use only this workspace.'}]},contents:[{role:'user',parts:[{text:'Sales summary'}]}],generationConfig:{maxOutputTokens:1800}};
  const calls=[];
  let view='',resets=0;
  const complete='{"reply":"Summary","actions":[]}';
  const result=await generateWithFallback({
    geminiKey:'fixture',requestOptions:{method:'POST',headers:{},body:JSON.stringify(body)},
    onTextChunk:s=>{view+=s},onStreamReset:()=>{view='';resets++},
    fetchImpl:async(_,options)=>{
      calls.push(JSON.parse(options.body));
      const events=calls.length===1?[{content:{parts:[{text:'{"reply":"unfinished'}]}},{finishReason:'MAX_TOKENS'}]:[{finishReason:'STOP',content:{parts:[{text:complete}]}}];
      return new Response(events.map(c=>'data: '+JSON.stringify({candidates:[c]})+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
    }
  });
  assert.equal(result.ok,true);
  assert.equal(calls.length,2);
  assert.equal(resets,1);
  assert.equal(view,complete);
  assert.deepEqual(calls[0].system_instruction,body.system_instruction);
  assert.deepEqual(calls[1].contents,body.contents);
  assert.deepEqual(calls[1].system_instruction.parts[0],body.system_instruction.parts[0]);
  assert.match(calls[1].system_instruction.parts[1].text,/Never submit partial actions/);
  assert.equal(calls[1].generationConfig.maxOutputTokens,1800);
});
