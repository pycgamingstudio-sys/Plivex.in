import test from "node:test"
import assert from "node:assert/strict"
import {quiet,chatUrl,roomLabel,flags} from "../../lib/teamInbox.mjs"
test("team inbox respects quiet periods across midnight and manual mute",()=>{
 const prefs={quiet_start:"22:00:00",quiet_end:"07:30:00"}
 const at=(h,m=0)=>new Date(2026,0,1,h,m)
 for(const time of [at(22),at(1),at(7,29)])assert.ok(quiet(prefs,time))
 assert.equal(quiet(prefs,at(7,30)),false)
 assert.equal(quiet({...prefs,muted:true},at(9)),true)
 assert.equal(quiet({},at(9)),false)
})
test("private titles contain only other member name and role",()=>{
 assert.equal(roomLabel({kind:"private",pair_key:"a:b"},[{id:"a",name:"A"},{id:"b",name:"B",role:"manager",email:"private@example.test"}],"a"),"B (manager)")
 assert.equal(chatUrl("a&b"),"/workspace/messages?room=a%26b")
 assert.equal(flags.length,5)
})
