import PayrollDemo from "./payroll/PayrollDemo";
import ReviewedPayroll, { SlipHistory } from "./payroll/ReviewedPayroll";
import { usePaywall } from "@/lib/paywall";
import TaxLookup from "@/components/workspace/TaxLookup";
import { ErrorState } from "@/components/ui/workspace";
import {useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useAuth} from "@/lib/AuthContext";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";
import WorkspaceHRManagement from "@/components/workspace/hr/WorkspaceHRManagement";
import WorkspaceUAEPayroll from "@/components/workspace/payroll/WorkspaceUAEPayroll";

const panel="space-y-3 rounded-xl border bg-white p-4";
const field="block w-full rounded-lg border p-2";
const controls={
 salary:["Salary structure",["employee","Employee","employees"],["from","Effective date","date"],["gross","Monthly gross","number"],["pf_base","PF assessment base","number"],["esi_base","ESI assessment base","number"]],
 rule:["Draft payroll rule",["kind","Component","kinds"],["employee","Employee for salary TDS","employees",true],["state","State for PT or *"],["from","Effective from","date"],["to","Effective through","date"],
   ["employee_rate","Employee rate as a decimal","number"],["employer_rate","Employer rate as a decimal","number"],["fixed","Fixed deduction","number"],["floor","Minimum gross","number"],["limit","Upper gross limit (exclusive)","number",true],["cap","Contribution base cap","number",true],["evidence","Source and calculation reference"]],
 run:["Draft payroll run",["period","First day of payroll month","date"],["expense_account","Salary expense account","expenses"],["wages_account","Wages payable account","liabilities"],["statutory_account","Statutory payable account","liabilities"]],
 adjust:["Payroll adjustment",["run","Draft run","runs"],["employee","Employee","employees"],["amount","Adjustment amount","number"],["reason","Reason"]],
};
const queries=[
 ["employees","workspace_hr_employees","id,name,user_id,state_code"],["rules","workspace_hr_rules","id,kind,assessment_employee,state_code,starts_on,ends_on,employee_rate,employer_rate,fixed_amount,wage_floor,wage_limit,base_cap,evidence,verified_at"],
 ["runs","workspace_hr_payroll_runs","id,period,status,journal_id"],["slips","workspace_hr_payslips","id,run_id,employee_id,gross,deductions,employer_cost,net,breakdown,published_at"],
];
export function PayrollCard({ home = false, onRetry } = {}){
 const {user}=useAuth();const [r,set]=useState(null);
 useEffect(()=>{let live=true;set(null);if(user?.workspace_id&&user?.country_code)supabase.from("workspace_hr_payroll_runs").select("id,period,status").eq("workspace_id",user.workspace_id).eq("country_code",user.country_code).neq("status","finalized").order("period").limit(3).then(x=>{if(live)set(x);});return()=>{live=false;};},[user?.workspace_id,user?.country_code]);
 if (r?.error && home) return null;
  if (r?.error && onRetry) return <ErrorState message="Could not load this summary." onRetry={onRetry} />;
  return <section className={panel}><h2>Payroll</h2>{!r?<p>Checking payroll…</p>:r.error?<p>Payroll unavailable.</p>:r.data?.length?r.data.map(x=><p key={x.id}><Link to={"/workspace/payroll?run="+x.id}>{x.period} · {x.status.replaceAll("_"," ")}</Link></p>):<p>No open payroll runs.</p>}<div className="flex flex-wrap gap-3"><Link to="/workspace/payroll" className="text-violet-700 underline">Open Payroll workspace</Link><Link to="/workspace/hr" className="text-violet-700 underline">Human Resources</Link></div></section>;
}
export function WorkspacePayroll(){
 const {user}=useAuth();
 return <PayrollByWorkspace key={[user?.workspace_id,user?.country_code,user?.currency_code].join("|")}/>;
}
function PayrollByWorkspace(){
 const {canAccess,planLoading,requireFeature}=usePaywall();
 const {user}=useAuth(), ws=user?.workspace_id;const [params]=useSearchParams();
 const [data,setData]=useState(null),[reload,refresh]=useState(0),[notice,setNotice]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[country,setCountry]=useState("");
 const keys=useRef(new Map());
 useEffect(()=>{if(!ws)return;let live=true;
  const lookup=queries.map(([,table,cols])=>supabase.from(table).select(cols).eq("workspace_id",ws).order("created_at",{ascending:false}).limit(300));
  Promise.all([...lookup,
   supabase.from("accounting_accounts").select("id,name,account_type").eq("workspace_id",ws).eq("is_active",true),
   supabase.from("workspace_settings").select("country_code,currency_code").eq("workspace_id",ws).maybeSingle()
  ]).then(rows=>{
   if(!live)return;
   if(rows.slice(0,queries.length).some(r=>r.error) || rows[queries.length+1].error)setError("Some payroll records or workspace settings could not load. Check your access and retry.");
   const settings=rows[queries.length+1].data;
   const matches=settings?.country_code===user?.country_code&&settings?.currency_code===user?.currency_code;
   setCountry(matches?settings?.country_code:"");
   if(!matches)setError("Refresh your workspace country and currency before opening payroll.");
   const out=Object.fromEntries(queries.map(([k],i)=>[k,rows[i].data||[]]));
   const accounts=rows[queries.length].data||[];
   out.expenses=accounts.filter(a=>a.account_type==="expense");out.liabilities=accounts.filter(a=>a.account_type==="liability");
   out.kinds=["PF","ESI","PT","TDS"].map(id=>({id,name:id}));setData(out);
  });return()=>{live=false;};
 },[ws,reload,user?.country_code,user?.currency_code]);
 const run=async(cmd,v={})=>{
  const stamp=JSON.stringify([ws,cmd,v]);if(!keys.current.has(stamp))keys.current.set(stamp,crypto.randomUUID());
  setBusy(true);setError("");setNotice("");
  try{const {data:r,error:err}=await supabase.rpc("main_workspace_hr_command",{w:ws,cmd,k:keys.current.get(stamp),v});
   if(err||!r?.ok)throw new Error(err?.message||"Could not save.");keys.current.delete(stamp);setNotice("Saved.");refresh(x=>x+1);
  }catch(issue){setError(issue.message);}finally{setBusy(false);}
 };
 const form=cmd=>{const [label,...fields]=controls[cmd];return <details key={cmd} className={panel}><summary>{label}</summary><form className="space-y-2" onSubmit={e=>{e.preventDefault();run(cmd,Object.fromEntries([...new FormData(e.currentTarget)].filter(([,v])=>v!=="")));}}>
   {fields.map(([key,title,type,optional])=><label key={key} className="block">{title}{Array.isArray(data[type])?<select name={key} className={field} required={!optional}>
     <option value="">Select</option>{data[type].map(o=><option key={o.id} value={o.id}>{o.name||o.period||o.id}</option>)}</select>:
     <input name={key} className={field} type={type||"text"} step={type==="number"?"any":undefined} required={!optional}/>}</label>)}
   <Button disabled={busy}>Save {label.toLowerCase()}</Button></form></details>;};
 if(!country||country!==user?.country_code) return <div className="mx-auto max-w-3xl space-y-4 p-4"><h1 className="text-2xl font-bold">Payroll</h1><p>Loading payroll workspace…</p>{error&&<p role="alert">{error}</p>}<button className="rounded-lg border px-3 py-2" onClick={()=>refresh(x=>x+1)}>Retry</button></div>;
 if(planLoading||!data) return <p>Checking workspace access…</p>;
 if(!canAccess("payroll")) return <section className={panel}>
   <PayrollDemo workspace={ws}/>
   <button className="rounded-lg border p-3" onClick={()=>requireFeature("payroll")}>Payroll · Available in Business</button>
   <SlipHistory data={{...data,slips:data.slips.filter(s=>s.published_at)}} currency={user.currency_code}/>
 </section>;
 if(country==="AE") return <div className="mx-auto max-w-5xl space-y-4 p-4"><h1 className="text-2xl font-bold">Employee payroll · UAE</h1><TaxLookup payroll /><WorkspaceUAEPayroll workspaceId={ws}/></div>;
 if(country!=="IN") return <ReviewedPayroll workspace={ws} currency={user.currency_code} country={country} data={data} refresh={refresh} run={run} busy={busy} error={error} notice={notice}/>;
 return <div className="mx-auto max-w-3xl space-y-4 p-4"><h1 className="text-2xl font-bold">Employee payroll · India</h1><TaxLookup payroll />
  {error&&<p role="alert">{error} <button onClick={()=>refresh(x=>x+1)}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
  {!data?<p>Loading HR records…</p>:<>
   <section className={panel}><h2>Payslips</h2>{!data.slips.length?<p>No payslips available.</p>:data.slips.filter(s=>!params.get("employee") || params.get("employee")===s.employee_id).map(s=><details key={s.id}><summary>{data.employees.find(e=>e.id===s.employee_id)?.name} · net {user?.currency_code} {s.net} · {s.published_at?"Published":"Review"}</summary><p>Gross {s.gross} · deductions {s.deductions} · employer contribution {s.employer_cost}</p>
     {["PF","ESI","PT","TDS"].map(kind=><p key={kind}>{kind} · employee {s.breakdown[kind]?.employee} · employer {s.breakdown[kind]?.employer}</p>)}</details>)}</section>
   <details className={panel}><summary>Payroll setup</summary>{["salary","rule","run","adjust"].map(form)}</details>
   <section className={panel}><h2 id="module-payroll" tabIndex={-1} style={{ scrollMarginTop: "9rem" }}>Payroll rules</h2>{!data.rules.length&&<p>No rules configured. An accountant must verify India rules before calculation.</p>}
    {data.rules.map(r=><details key={r.id}><summary>{r.kind} · {r.state_code} · {r.verified_at?"Verified":"Draft"}</summary>
     <p>{r.starts_on} – {r.ends_on} · employee rate {r.employee_rate} · employer rate {r.employer_rate} · fixed {r.fixed_amount}</p><p>Gross range {r.wage_floor} to {r.wage_limit??"unlimited"} · contribution base cap {r.base_cap??"none"} · assessment {r.assessment_employee||"general"}</p><p>{r.evidence}</p>
     {!r.verified_at&&<Button disabled={busy} onClick={()=>run("verify_rule",{id:r.id})}>Verify rule as accountant</Button>}</details>)}</section>
   <section className={panel}><h2>Run payroll</h2>{!data.runs.length&&<p>No payroll runs.</p>}{data.runs.filter(r=>!params.get("run")||r.id===params.get("run")).map(r=><div key={r.id}><p>{r.period} · {r.status} {r.journal_id&&"· Posted to Books"}</p>
    <p>Gross {data.slips.filter(s=>s.run_id===r.id).reduce((n,s)=>n+Number(s.gross),0).toFixed(2)} · net {data.slips.filter(s=>s.run_id===r.id).reduce((n,s)=>n+Number(s.net),0).toFixed(2)} (loaded payslips)</p>
    {r.status!=="finalized"&&<Button disabled={busy} onClick={()=>run(({draft:"calculate",review:"request",awaiting_approval:"finalize"})[r.status],{run:r.id})}>{({draft:"Calculate",review:"Request payroll approval",awaiting_approval:"Finalize approved run"})[r.status]}</Button>}</div>)}</section>
  </>}</div>;
}

export default function WorkspaceHR(){ return <WorkspaceHRManagement />; }
