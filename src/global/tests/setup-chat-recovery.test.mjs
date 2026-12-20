import test from "node:test"
import assert from "node:assert/strict"
import {advanceGuide,restoreSupply} from "../../lib/setupGuide.mjs"
import {sendParts} from "../../lib/teamInbox.mjs"

test("skipped steps survive finish, resume and completion",()=>{
  const ids=["profile","data","invoice"]
  let state=advanceGuide(ids,{},0,true)
  state=advanceGuide(ids,state,1,false)
  state=advanceGuide(ids,state,2,true)
  assert.deepEqual(state,{finished:true,index:0,skipped:["profile","invoice"]})
  state=advanceGuide(ids,state,0,false)
  assert.equal(state.index,2)
  assert.deepEqual(advanceGuide(ids,state,2,false).skipped,[])
  assert.deepEqual(advanceGuide(ids,state,0,false,true).skipped,[])
  assert.equal(restoreSupply("services"),"services")
  assert.equal(restoreSupply("unknown"),"both")
})

test("retry after file and record failures never posts the text or successful file twice",async()=>{
  const progress={}, calls=[]
  let uploadFails=true,linkFails=true
  const send=()=>sendParts(progress,async()=>{calls.push("post");return "mid"},
    async id=>{assert.equal(id,"mid");calls.push("file");if(uploadFails)throw Error("file")},
    async id=>{assert.equal(id,"mid");calls.push("card");if(linkFails)throw Error("card")})
  await assert.rejects(send,/file/)
  uploadFails=false
  await assert.rejects(send,/card/)
  linkFails=false
  await send()
  assert.deepEqual(calls,["post","file","file","card","card"])
})
