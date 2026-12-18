import { ErrorState } from "@/components/ui/workspace";
import {useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useAuth} from "@/lib/AuthContext";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";

const panel="space-y-3 rounded-xl border bg-white p-4";
const field="block w-full rounded-lg border p-2";
const formatWorkspaceMoney=(value,currency,locale)=>{const code=/^[A-Z]{3}$/.test(String(currency||""))?currency:"INR";return new Intl.NumberFormat(locale||"en-IN",{style:"currency",currency:code}).format(Number(value||0));};
const controls={
 employee:["Add employee",["user","Team member","members"],["name","Employee name"],["state","State code"]],
 contract:["Employment contract",["employee","Employee","employees"],["from","Start date","date"],["to","End date","date",true]],
 salary:["Salary structure",["employee","Employee","employees"],["from","Effective date","date"],["gross","Monthly gross","number"],["pf_base","PF assessment base","number"],["esi_base","ESI assessment base","number"]],
 leave_type:["Leave type",["name","Leave type name"]],
 holiday:["Holiday",["day","Holiday date","date"],["name","Holiday name"]],
 leave:["Request leave",["type","Leave type","types"],["from","First day","date"],["to","Last day","date"]],
 rule:["Draft payroll rule",["kind","Component","kinds"],["employee","Employee for salary TDS","employees",true],["state","State for PT or *"],["from","Effective from","date"],["to","Effective through","date"],
   ["employee_rate","Employee rate as a decimal","number"],["employer_rate","Employer rate as a decimal","number"],["fixed","Fixed deduction","number"],["floor","Minimum gross","number"],["limit","Upper gross limit (exclusive)","number",true],["cap","Contribution base cap","number",true],["evidence","Source and calculation reference"]],
 run:["Draft payroll run",["period","First day of payroll month","date"],["expense_account","Salary expense account","expenses"],["wages_account","Wages payable account","liabilities"],["statutory_account","Statutory payable account","liabilities"]],
 adjust:["Payroll adjustment",["run","Draft run","runs"],["employee","Employee","employees"],["amount","Adjustment amount","number"],["reason","Reason"]],
};
const queries=[
 ["employees","workspace_hr_employees","id,name,user_id,state_code"],["types","workspace_hr_leave_types","id,name"],
 ["attendance","workspace_hr_attendance","id,employee_id,checked_in,checked_out"],["leave","workspace_hr_leave_requests","id,employee_id,starts_on,ends_on,status"],
 ["holidays","workspace_hr_holidays","id,name,day"],["rules","workspace_hr_rules","id,kind,assessment_employee,state_code,starts_on,ends_on,employee_rate,employer_rate,fixed_amount,wage_floor,wage_limit,base_cap,evidence,verified_at"],
 ["runs","workspace_hr_payroll_runs","id,period,status,journal_id"],["slips","workspace_hr_payslips","id,run_id,employee_id,gross,deductions,employer_cost,net,breakdown,published_at"],
];
export function PayrollCard({ home = false, onRetry } = {}){
 const {user}=useAuth();const [r,set]=useState(null);
 useEffect(()=>{let live=true;if(user?.workspace_id)supabase.from("workspace_hr_payroll_runs").select("id,period,status").eq("workspace_id",user.workspace_id).neq("status","finalized").order("period").limit(3).then(x=>{if(live)set(x);});return()=>{live=false;};},[user?.workspace_id]);
 if (r?.error && home) return null;
  if (r?.error && onRetry) return <ErrorState message="Could not load this summary." onRetry={onRetry} />;
  return <section className={panel}><h2>Payroll</h2>{!r?<p>Checking payroll…</p>:r.error?<p>Payroll unavailable.</p>:r.data?.length?r.data.map(x=><p key={x.id}><Link to={"/workspace/hr?run="+x.id}>{x.period} · {x.status.replaceAll("_"," ")}</Link></p>):<p>No open payroll runs.</p>}<Link to="/workspace/hr" className="text-violet-700 underline">Attendance, leave and payslips</Link></section>;
}
export default function WorkspaceHR(){
 const {user}=useAuth(), ws=user?.workspace_id;const [params]=useSearchParams();
 const [data,setData]=useState(null),[reload,refresh]=useState(0),[notice,setNotice]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const keys=useRef(new Map());
 useEffect(()=>{if(!ws)return;let live=true;
  const lookup=queries.map(([,table,cols])=>supabase.from(table).select(cols).eq("workspace_id",ws).order("created_at",{ascending:false}).limit(300));
  Promise.all([...lookup,supabase.from("workspace_members").select("user_id,name").eq("workspace_id",ws).eq("status","active"),
    supabase.from("accounting_accounts").select("id,name,account_type").eq("workspace_id",ws).eq("is_active",true)]).then(rows=>{
   if(!live)return;
   if(rows.slice(0,queries.length).some(r=>r.error))setError("Some HR records could not load. Check your access and retry.");
   const out=Object.fromEntries(queries.map(([k],i)=>[k,rows[i].data||[]]));
   out.members=(rows[queries.length].data||[]).map(m=>({id:m.user_id,name:m.name}));
   const accounts=rows[queries.length+1].data||[];
   out.expenses=accounts.filter(a=>a.account_type==="expense");out.liabilities=accounts.filter(a=>a.account_type==="liability");
   out.kinds=["PF","ESI","PT","TDS"].map(id=>({id,name:id}));setData(out);
  });return()=>{live=false;};
 },[ws,reload]);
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
 return <div className="mx-auto max-w-3xl space-y-4 p-4"><h1 className="text-2xl font-bold">Team HR and payroll</h1>
  {error&&<p role="alert">{error} <button onClick={()=>refresh(x=>x+1)}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
  {!data?<p>Loading HR records…</p>:<>
   <section className={panel}><h2>Attendance</h2><Button disabled={busy} onClick={()=>run("check_in")}>Check in</Button> <Button disabled={busy} onClick={()=>run("check_out")}>Check out</Button>
    {!data.attendance.length?<p>No attendance recorded.</p>:data.attendance.map(a=><p key={a.id}>{new Date(a.checked_in).toLocaleString(user?.locale_code||"en-IN")} · {a.checked_out?new Date(a.checked_out).toLocaleString(user?.locale_code||"en-IN"):"Checked in"}</p>)}</section>
   {form("leave")}<section className={panel}><h2>Leave and holidays</h2>{!data.leave.length&&<p>No leave requests.</p>}{data.leave.map(l=><p key={l.id}>{l.starts_on} – {l.ends_on} · {l.status}
    {l.status==="requested"&&["approved","rejected"].map(status=><button className="ml-3 underline" key={status} disabled={busy} onClick={()=>run("decide_leave",{id:l.id,status})}>{status==="approved"?"Approve":"Reject"}</button>)}</p>)}{data.holidays.map(h=><p key={h.id}>{h.day} · {h.name}</p>)}</section>
   <section className={panel}><h2>Payslips</h2>{!data.slips.length?<p>No payslips available.</p>:data.slips.filter(s=>!params.get("employee") || params.get("employee")===s.employee_id).map(s=><details key={s.id}><summary>{data.employees.find(e=>e.id===s.employee_id)?.name} · net {user?.currency_code} {s.net} · {s.published_at?"Published":"Review"}</summary><p>Gross {s.gross} · deductions {s.deductions} · employer contribution {s.employer_cost}</p>
     {["PF","ESI","PT","TDS"].map(kind=><p key={kind}>{kind} · employee {s.breakdown[kind]?.employee} · employer {s.breakdown[kind]?.employer}</p>)}</details>)}</section>
   <details className={panel}><summary>HR setup</summary>{["employee","contract","salary","leave_type","holiday","rule","run","adjust"].map(form)}</details>
   <section className={panel}><h2 id="module-payroll" tabIndex={-1} style={{ scrollMarginTop: "9rem" }}>Payroll rules</h2>{!data.rules.length&&<p>No rules configured. An accountant must verify India rules before calculation.</p>}
    {data.rules.map(r=><details key={r.id}><summary>{r.kind} · {r.state_code} · {r.verified_at?"Verified":"Draft"}</summary>
     <p>{r.starts_on} – {r.ends_on} · employee rate {r.employee_rate} · employer rate {r.employer_rate} · fixed {r.fixed_amount}</p><p>Gross range {r.wage_floor} to {r.wage_limit??"unlimited"} · contribution base cap {r.base_cap??"none"} · assessment {r.assessment_employee||"general"}</p><p>{r.evidence}</p>
     {!r.verified_at&&<Button disabled={busy} onClick={()=>run("verify_rule",{id:r.id})}>Verify rule as accountant</Button>}</details>)}</section>
   <section className={panel}><h2>Run payroll</h2>{!data.runs.length&&<p>No payroll runs.</p>}{data.runs.filter(r=>!params.get("run")||r.id===params.get("run")).map(r=><div key={r.id}><p>{r.period} · {r.status} {r.journal_id&&"· Posted to Books"}</p>
    <p>Gross {formatWorkspaceMoney(data.slips.filter(s=>s.run_id===r.id).reduce((n,s)=>n+Number(s.gross),0),user?.currency_code,user?.locale_code)} · net {formatWorkspaceMoney(data.slips.filter(s=>s.run_id===r.id).reduce((n,s)=>n+Number(s.net),0),user?.currency_code,user?.locale_code)} (loaded payslips)</p>
    {r.status!=="finalized"&&<Button disabled={busy} onClick={()=>run(({draft:"calculate",review:"request",awaiting_approval:"finalize"})[r.status],{run:r.id})}>{({draft:"Calculate",review:"Request payroll approval",awaiting_approval:"Finalize approved run"})[r.status]}</Button>}</div>)}</section>
  </>}</div>;
}
