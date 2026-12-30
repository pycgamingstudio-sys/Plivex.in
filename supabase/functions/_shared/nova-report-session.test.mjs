import test from "node:test";
import assert from "node:assert/strict";
import {reportSession} from "./nova-report-session.mjs";
const app={channel:"app",workspaceId:"main",userId:"actor"};
const wa={channel:"whatsapp",link:"link",event:"event",role:"admin"};
const data={role:"admin",currency:"GBP",asOf:"2026-12-30",open:8,late:2,undated:1,d7:1,d30:3,d90:4};
for(const [source,target,prompt] of [[app,wa,"app wali report"],[wa,app,"resume whatsapp report"]]){
  for(const days of [0,7,30,90])test(source.channel+" to "+target.channel+" recomputes "+days,async()=>{
    let saved=null;
    const admin={rpc:async(name,args)=>{
      assert.equal(name,"nova_report_continuity");
      if(args.operation==="remember")saved=args.topic;
      return {data:saved};
    }};
    const reader={rpc:async(name,args)=>({data:{...data,late:saved?3:2}})};
    const first=await reportSession(days?"invoices due in "+days+" days":"invoice due calendar",source,admin,reader);
    assert.match(first.reply,/Overdue 2/);
    assert.equal(saved,"due"+(days||""));
    const next=await reportSession(prompt,target,admin,reader);
    assert.match(next.reply,/Overdue 3/);
    assert.equal(next.role,"admin");
    if(days)assert.ok(next.reply.includes(String(days)));
  });
}
test("no command or manager claim replay",async()=>{
  for(const topic of ["approve","due365","send","growth",null]){
    let read=false;
    const result=await reportSession("app wali report",wa,{rpc:async()=>({data:topic})},{rpc:()=>{read=true;}});
    assert.equal(read,false);
    assert.equal(result.role,undefined);
  }
  assert.equal(await reportSession("app wali report bhejo",wa),null);
});
test("role mismatch, malformed snapshot and outage never expose a count",async()=>{
  for(const item of [{...data,role:"manager"},{...data,late:20},null]){
    const result=await reportSession("owner priorities",wa,null,{rpc:async()=>({data:item})});
    assert.doesNotMatch(result.reply,/GBP/);
    assert.equal(result.role,undefined);
  }
});
test("priorities identify overdue, missing dates and upcoming collections",async()=>{
  const result=await reportSession("aaj ke teen kaam",app,null,{rpc:async()=>({data})});
  assert.match(result.reply,/2 overdue/);
  assert.match(result.reply,/1 bills ki due date missing/);
  assert.match(result.reply,/7 din/);
});
for(const role of ["admin","manager","accountant"])test("morning brief role "+role,async()=>{
 const row={...data,role,lowStock:6,monthly:[{month:"2026-10-01",currency:"GBP",sales_minor:10000,invoice_count:5},{month:"2026-11-01",currency:"GBP",sales_minor:8000,invoice_count:4}]};
 const reader={rpc:async(name)=>name==="nova_owner_round"?{data:row}:null};
 const result=await reportSession("morning owner brief",{...wa,role},null,reader);
 assert.match(result.reply,/-20.00%/);
 assert.match(result.reply,/2 overdue/);
 assert.equal(result.reply.includes("reorder level 6"),role!=="accountant");
});
