import test from "node:test"
import assert from "node:assert/strict"
import {guidedInput,acceptGuide} from "../../lib/guidedInvoice.mjs"
import {newAlerts,quiet,chatUrl} from "../../lib/teamInbox.mjs"

test("guide isolates identity and accepts only editable invoice fields",()=>{
  const user={id:"u",workspace_id:"w"}
  const input={name:" Neha ",item:"Paper",amount:"42.50",taxRate:99,currency:"USD"}
  const guide=guidedInput(input,user)
  assert.deepEqual(acceptGuide(guide,user),{owner:"u",workspace:"w",item:"Paper",name:"Neha",amount:"42.50"})
  assert.equal(acceptGuide({...guide,item:{},currency:"USD"},user),null)
  assert.equal(acceptGuide(guide,{...user,id:"other"}),null)
  assert.equal(acceptGuide(guide,{...user,workspace_id:"other"}),null)
  for(const amount of ["","-1","1.001","Infinity","0","1e6"])assert.equal(guidedInput({...input,amount},user),null)
})
test("device alerts skip initial history, unchanged counts and quiet conversations",()=>{
  const row={room:"a",sender:"u",unread:2}
  assert.deepEqual(newAlerts(null,[row]),[])
  assert.deepEqual(newAlerts([row],[row]),[])
  assert.deepEqual(newAlerts([],[{...row,silent:quiet({quiet_start:"22:00",quiet_end:"07:00"},new Date(2026,1,1,1))}]),[])
  assert.deepEqual(newAlerts([{...row,unread:1}],[row]),[row])
  assert.equal(chatUrl("x&other"),"/workspace/messages?room=x%26other")
})
