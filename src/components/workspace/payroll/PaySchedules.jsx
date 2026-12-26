import {scheduleIssue} from "./scheduleValidation.mjs";
import {useState} from "react";
import {supabase} from "@/api/backendClient";

export async function schedule(workspace,op,args={}){
  const {data,error}=await supabase.rpc("workspace_pay_schedule",{w:workspace,op,args});
  if(error)throw Error(error.message.replaceAll("_"," "));
  return data;
}
const field="block w-full min-w-0 rounded-lg border p-2";
const button="rounded-lg border px-3 py-2 font-semibold text-blue-700 disabled:opacity-50";
function Line({side,name}){
  const [count,setCount]=useState(0);
  const key=side+"/"+name;
  return <div className="space-y-2 border-b py-3">
    <strong>{name}</strong>
    <label className="block">Fixed amount<input required name={key} className={field} type="number" min="0" step="0.01"/></label>
    {Array.from({length:count},(_,i)=><div key={i} className="grid grid-cols-2 gap-2">
      <label>Up to gross<input required type="number" name={key+"/to"} min="0.01" step="0.01" className={field}/></label>
      <label>Rate %<input required type="number" name={key+"/rate"} min="0" max="100" step="0.000001" className={field}/></label>
    </div>)}
    <button className={button} type="button" disabled={count>=30} onClick={()=>setCount(count+1)}>Add band</button>
    {count>0&&<button className={button} type="button" onClick={()=>setCount(count-1)}>Remove last band</button>}
  </div>;
}
export default function PaySchedules({spec,data,workspace,current,refresh,busy,currency,reviewOnly=false}){
  const [issue,setIssue]=useState("");
  const [rows,setRows]=useState(null),[status,setStatus]=useState(""),[pending,setPending]=useState(false);
  async function apply(op,args,form){
    if(busy||pending)return;
    setPending(true);setStatus("");
    try{
      const result=await schedule(workspace,op,args);
      if(form)form.reset();
      if(op==="generate")refresh(x=>x+1);
      setRows(op==="list"?result:await schedule(workspace,"list"));
      if(op==="generate")setStatus(result.count+" drafts created. Existing amounts were preserved.");
      if(op==="propose")setStatus("Schedule saved for independent accountant review.");
    }catch(e){setStatus(e.message)}finally{setPending(false)}
  }
  function propose(event){
    event.preventDefault();
    const form=event.currentTarget,v=new FormData(form);
    const rules={gross:v.get("gross"),basis:v.get("basis")};
    for(const side of ["employee","employer"]){
      rules[side]={};
      for(const name of spec[side]){
        const key=side+"/"+name,rates=v.getAll(key+"/rate");
        rules[side][name]={fixed:v.get(key),bands:v.getAll(key+"/to").map((to,i)=>({to,rate:rates[i]}))};
      }
    }
    const problem=scheduleIssue(v.get("start"),v.get("end"),rules);
    setIssue(problem);
    if(problem)return;
    apply("propose",{employee:v.get("person"),starts:v.get("start")+"-01",ends:v.get("end")+"-01",rules},form);
  }
  return <details className="space-y-3 rounded-xl border bg-white p-4" onToggle={e=>{if(e.currentTarget.open)apply("list")}}>
    <summary className="font-bold">Automatic monthly drafts · {currency}</summary>
    <p>Approved schedules fill new runs for full months in the same region. Review each month before issuing payslips. Use manual assessment for cumulative withholding, changing allowances or partial months.</p>
    {spec.manage&&current&&<button className={button} disabled={busy||pending} onClick={()=>apply("generate",{run:current.id})}>Fill missing drafts for {current.period}</button>}
    {spec.manage&&<details><summary>Set up a monthly schedule</summary>
      <form className="space-y-3 pt-3" onSubmit={propose} onChange={()=>setIssue("")}>
        <label>Employee<select className={field} required name="person"><option value="">Choose employee</option>{data.employees.map(e=><option key={e.id} value={e.id}>{e.name} · {e.state_code}</option>)}</select></label>
        <label>First month<input className={field} type="month" name="start" required/></label>
        <label>Last month included (up to 12 months)<input className={field} type="month" name="end" required/></label>
        <label>Monthly gross<input className={field} required type="number" min="0.01" step="0.01" name="gross"/></label>
        <label>Jurisdiction, tax year and rule source<input className={field} name="basis" minLength={8} maxLength={200} required/></label>
        <p>Enter 0 for unused fixed amounts. Each band adds its rate on monthly gross above the previous ceiling, starting from zero. Nothing accrues above the last ceiling. Round once per component to two decimals.</p>
        {["employee","employer"].map(side=><fieldset key={side}><legend className="font-bold uppercase">{side}</legend>{spec[side].map(name=><Line key={name} name={name} side={side}/>)}</fieldset>)}
        {issue&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{issue}</p>}
        <button className={button} disabled={busy||pending}>Submit schedule for review</button>
      </form>
    </details>}
    <p role="status">{pending?"Loading schedules…":status}</p>
    {rows?.length===0&&<p>No active schedules.</p>}
    {rows?.map(s=><details key={s.id}><summary>{s.name} · {s.region} · {s.starts.slice(0,7)} – {s.ends.slice(0,7)} · {s.verified?"Approved":"For review"}</summary>
      <p>{s.rules.basis}</p>
      <p>Gross {s.totals.gross} · Net {s.totals.net} · Employer contributions {s.totals.employer}</p>
      {["employee","employer"].map(side=><section key={side}><strong>{side}</strong>{Object.entries(s.rules[side]).map(([name,line])=><p key={name}>{name} · Fixed {line.fixed}{line.bands.map(b=>" + "+b.rate+"% up to "+b.to).join("")} = {s.totals.components[side+" · "+name]}</p>)}</section>)}
      {s.canVerify&&!s.verified&&<button disabled={pending||busy} className={button} onClick={()=>apply("approve",{id:s.id})}>Approve schedule</button>}
      {!reviewOnly&&<button disabled={pending||busy} className={button} onClick={()=>apply("stop",{id:s.id})}>Stop future use</button>}
    </details>)}
  </details>;
}
