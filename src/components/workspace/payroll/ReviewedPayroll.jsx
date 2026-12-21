import PaySchedules, {schedule} from "./PaySchedules";
import {useCallback,useEffect,useState} from "react";
import {supabase} from "@/api/backendClient";

const panel="rounded-2xl border bg-white p-4 space-y-3";
const input="mt-1 block min-h-11 w-full rounded-lg border px-2";
const action="min-h-11 rounded-xl bg-blue-700 px-4 font-semibold text-white disabled:opacity-50";

export function Component({name,side,demo=false}) {
  const [rate,setRate]=useState(false);
  const prefix=side+"/"+name+"/";
  return <div className="grid items-end gap-2 border-b py-2 sm:grid-cols-3">
    <label>{name}<select className={input} value={rate?"rate":"amount"} onChange={e=>setRate(e.target.value==="rate")}>
      <option value="amount">Fixed amount</option><option value="rate">Base × rate</option>
    </select></label>
    {rate ? <><label>Assessable base<input required className={input} type="number" min="0.01" step="0.01" name={prefix+"base"}/></label>
      <label>Rate %<input required className={input} type="number" min="0.000001" max="100" step="0.000001" name={prefix+"percent"}/></label></> :
      <label>Amount<input required className={input} type="number" min="0" step="0.01" defaultValue={demo?0:undefined} name={prefix+"amount"}/></label>}
  </div>;
}

export function SlipHistory({data,currency}) {
  return <section className={panel}><h2 className="font-semibold">Payslips</h2>
    {!data.slips.length && <p>No payslips available.</p>}
    {data.slips.map(s=><details key={s.id}><summary>
      {data.employees.find(e=>e.id===s.employee_id)?.name} · {data.runs.find(r=>r.id===s.run_id)?.period} · {currency} {s.net} net · {s.published_at?"Published":"Review"}
    </summary><p>Gross {s.gross} · Deductions {s.deductions} · Employer contributions {s.employer_cost}</p>
    <dl>{Object.entries(s.breakdown||{}).map(([name,value])=><div className="flex justify-between" key={name}><dt>{name}</dt><dd>{typeof value==="object"?JSON.stringify(value):value}</dd></div>)}</dl>
    </details>)}
  </section>;
}

export default function ReviewedPayroll({workspace,country,data,currency,refresh,run,busy,error,notice}) {
  const [spec,setSpec]=useState(null),[problem,setProblem]=useState(""),[pending,setPending]=useState(false);
  const [selected,setSelected]=useState("");
  const drafts=data.runs.filter(r=>r.status==="draft");
  const current=drafts.find(r=>r.id===selected)||drafts[0];
  const request=useCallback(async(action,args={})=>{
    const {error,data:response}=await supabase.rpc("workspace_monthly_pay",{w:workspace,action,args});
    if(error)throw Error(error.message.replaceAll("_"," "));
    return response;
  },[workspace]);
  useEffect(()=>{
    let live=true;
    request("list").then(value=>{if(live)setSpec(value)}).catch(e=>{if(live)setProblem(e.message)});
    return ()=>{live=false};
  },[request]);
  async function submit(action,args) {
    if(pending||busy)return;
    setPending(true);setProblem("");
    try{
      await request(action,args);
      if(action==="create"){
        setSelected(args.run);
        try{await schedule(workspace,"generate",{run:args.run})}
        catch{setProblem("Run saved. Open Automatic monthly drafts to retry filling missing entries.")}
      }
      setSpec(await request("list"));
      refresh(x=>x+1);
    }catch(e){setProblem(e.message)}finally{setPending(false)}
  }
  function save(e){
    e.preventDefault();
    const values=new FormData(e.currentTarget);
    const details={country,currency,gross:values.get("gross"),basis:values.get("basis")};
    for(const side of ["employee","employer"]){
      details[side]={};
      for(const name of spec[side]){
        details[side][name]=Object.fromEntries(["base","percent","amount"].map(k=>[k,values.get(side+"/"+name+"/"+k)??"0"]));
      }
    }
    submit("save",{run:current.id,employee:values.get("person"),details});
  }
  const disabled=busy||pending;
  return <main className="mx-auto max-w-3xl space-y-4 p-4 text-sm text-slate-800" id="module-payroll">
    <h1 className="text-xl font-bold">Payroll · {country} · {currency} · Beta</h1>
    <p>Monthly payroll with accountant-reviewed inputs. Use assessed amounts for progressive withholding, annual caps and local rounding. No automatic tax filing.</p>
    {(problem||error)&&<p role="alert" className="rounded-lg bg-amber-50 p-3">{problem||error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {spec&&<PaySchedules {...{spec,data,workspace,current,refresh,busy:disabled,currency}}/>}
    {spec?.manage&&<details className={panel}><summary>New monthly run</summary>
      <form className="space-y-3" onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));submit("create",{...v,period:v.period+"-01",run:crypto.randomUUID()})}}>
        <label>Pay month<input required type="month" name="period" className={input}/></label>
        {[["expense_account","Salary expense",data.expenses],["wages_account","Wages payable",data.liabilities],["statutory_account","Statutory payable",data.liabilities]].map(([key,title,items])=>
          <label key={key}>{title}<select className={input} required name={key}><option value="">Select account</option>{items.map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select></label>)}
        <button className={action} disabled={disabled}>Create draft</button>
      </form>
    </details>}
    {spec?.manage&&current&&<section className={panel}>
      <label>Draft period<select className={input} value={current.id} onChange={e=>setSelected(e.target.value)}>{drafts.map(r=><option key={r.id} value={r.id}>{r.period}</option>)}</select></label>
      <form key={current.id+":"+spec.drafts.map(d=>d.revision).join(",")} className="space-y-3" onSubmit={save}>
        <label>Employee<select required name="person" className={input}><option value="">Select employee</option>{data.employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Gross pay including adjustments<input name="gross" type="number" step="0.01" min="0.01" required className={input}/></label>
        <label>Jurisdiction, tax period and calculation reference<input name="basis" minLength={8} maxLength={300} required className={input}/></label>
        <p>Explicitly enter 0 for any non-applicable amount. Use either a fixed amount or a percentage of an assessed base for each line.</p>
        {["employee","employer"].map(side=><fieldset key={side}><legend className="font-bold">{side==="employee"?"Employee deductions":"Employer contributions"}</legend>
          {spec[side].map(name=><Component key={name} name={name} side={side}/>)}</fieldset>)}
        <button className={action} disabled={disabled}>Save for accountant review</button>
        <p>Saving again replaces this employee’s draft assessment and requires a fresh review.</p>
      </form>
    </section>}
    {spec?.drafts.map(d=><details className={panel} key={d.revision}>
      <summary>{d.name} · {d.period} · {d.verified?"Verified":"Awaiting accountant"}</summary>
      <p>{d.details.basis}</p><p>Gross {d.totals.gross} · Deductions {d.totals.deductions} · Net {d.totals.net} · Employer contributions {d.totals.employer}</p>
      {["employee","employer"].map(side=><section key={side}><strong className="capitalize">{side}</strong>{Object.entries(d.details[side]).map(([k,v])=>
        <p key={k}>{k} · {Number(v.percent)>0?v.base+" × "+v.percent+"% = "+d.totals.components[side+" · "+k]:v.amount}</p>)}</section>)}
      {spec.review&&!d.verified&&<button className={action} disabled={disabled} onClick={()=>submit("verify",{run:d.run,employee:d.employee,revision:d.revision})}>Verify this assessment</button>}
    </details>)}
    {spec?.manage&&data.runs.map(r=><div key={r.id} className={panel}>
      <p>{r.period} · {r.status.replaceAll("_"," ")}</p>
      {r.status==="draft"&&<button className={action} disabled={disabled} onClick={()=>submit("calculate",{run:r.id})}>Calculate verified payslips</button>}
      {r.status==="review"&&<button className={action} disabled={disabled} onClick={()=>run("request",{run:r.id})}>Request approval</button>}
      {r.status==="awaiting_approval"&&<button className={action} disabled={disabled} onClick={()=>run("finalize",{run:r.id})}>Finalize approved run and post journal</button>}
    </div>)}
    <SlipHistory data={data} currency={currency}/>
  </main>;
}
