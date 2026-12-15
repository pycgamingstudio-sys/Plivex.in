import { ErrorState } from "@/components/ui/workspace";
import {useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useAuth} from "@/lib/AuthContext";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";

const panel="space-y-3 rounded-xl border bg-white p-4";
const field="block w-full rounded-lg border p-2";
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
 const [country,setCountry]=useState(""),[uaePreview,setUaePreview]=useState(null);
 const keys=useRef(new Map());
 useEffect(()=>{if(!ws)return;let live=true;
  const lookup=queries.map(([,table,cols])=>supabase.from(table).select(cols).eq("workspace_id",ws).order("created_at",{ascending:false}).limit(300));
  Promise.all([...lookup,supabase.from("workspace_hr_uae_documents").select("id,employee_id,document_type,expiry_date,status").eq("workspace_id",ws),supabase.from("workspace_hr_uae_pay_items").select("id,employee_id,item_type,code,amount,effective_from,effective_to").eq("workspace_id",ws),supabase.from("workspace_settings").select("country_code").eq("workspace_id",ws).maybeSingle(),supabase.from("workspace_hr_uae_profiles").select("employee_id,employee_code,employment_framework,worker_category,contract_type,hire_date,basic_salary,housing_allowance,transport_allowance,other_fixed_allowances").eq("workspace_id",ws),supabase.from("workspace_members").select("user_id,name").eq("workspace_id",ws).eq("status","active"),
    supabase.from("accounting_accounts").select("id,name,account_type").eq("workspace_id",ws).eq("is_active",true)]).then(rows=>{
   if(!live)return;
   if(rows.slice(0,queries.length).some(r=>r.error))setError("Some HR records could not load. Check your access and retry.");
   const out=Object.fromEntries(queries.map(([k],i)=>[k,rows[i].data||[]]));
   out.uaeDocuments=rows[queries.length].data||[];
   out.uaePayItems=rows[queries.length+1].data||[];
   setCountry(rows[queries.length+2].data?.country_code||"");
   out.uaeProfiles=rows[queries.length+3].data||[];
   out.members=(rows[queries.length+4].data||[]).map(m=>({id:m.user_id,name:m.name}));
   const accounts=rows[queries.length+5].data||[];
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
 const previewUaePayroll=async employeeId=>{setBusy(true);setError("");setUaePreview(null);try{const period=new Date();period.setDate(1);const {data:r,error:e}=await supabase.rpc("main_workspace_hr_uae_payroll_preview",{w:ws,e:employeeId,p:period.toISOString().slice(0,10)});if(e)throw e;setUaePreview(r);}catch(e){setError(e.message||"Could not calculate UAE payroll preview.");}finally{setBusy(false);}};
 const createUaeRecord=async(cmd,values)=>{setBusy(true);setError("");setNotice("");try{const {data:r,error:e}=await supabase.rpc(cmd,{w:ws,k:crypto.randomUUID(),v:values});if(e||!r?.ok)throw new Error(e?.message||"Could not save UAE HR record.");setNotice("UAE HR record saved.");refresh(x=>x+1);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const createUaeEmployee=async values=>{setBusy(true);setError("");setNotice("");try{const {data:r,error:e}=await supabase.rpc("main_workspace_hr_uae_employee_create",{w:ws,k:crypto.randomUUID(),v:values});if(e||!r?.ok)throw new Error(e?.message||"Could not create UAE employee.");setNotice("UAE employee saved.");refresh(x=>x+1);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const form=cmd=>{const [label,...fields]=controls[cmd];return <details key={cmd} className={panel}><summary>{label}</summary><form className="space-y-2" onSubmit={e=>{e.preventDefault();run(cmd,Object.fromEntries([...new FormData(e.currentTarget)].filter(([,v])=>v!=="")));}}>
   {fields.map(([key,title,type,optional])=><label key={key} className="block">{title}{Array.isArray(data[type])?<select name={key} className={field} required={!optional}>
     <option value="">Select</option>{data[type].map(o=><option key={o.id} value={o.id}>{o.name||o.period||o.id}</option>)}</select>:
     <input name={key} className={field} type={type||"text"} step={type==="number"?"any":undefined} required={!optional}/>}</label>)}
   <Button disabled={busy}>Save {label.toLowerCase()}</Button></form></details>;};
 return <div className="mx-auto max-w-3xl space-y-4 p-4"><h1 className="text-2xl font-bold">Team HR and payroll</h1>
  {error&&<p role="alert">{error} <button onClick={()=>refresh(x=>x+1)}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
  {!data?<p>Loading HR records…</p>:<>
   {country==="AE"&&<section className={panel}><h2>UAE employee records</h2><p>UAE employees can be registered without a Plivex login.</p><form className="grid gap-2 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();createUaeEmployee(Object.fromEntries(new FormData(e.currentTarget)));}}>{[["name","Employee name","text"],["employee_code","Employee code","text"],["hire_date","Hire date","date"],["basic_salary","Basic monthly salary (AED)","number"],["housing_allowance","Housing allowance","number"],["transport_allowance","Transport allowance","number"],["other_fixed_allowances","Other fixed allowances","number"],["contracted_monthly_hours","Contracted monthly hours","number"],["termination_date","Termination date (optional)","date"],["unpaid_absence_days","Unpaid absence days","number"]].map(([name,label,type])=><label key={name}>{label}<input name={name} type={type} min={type==="number"?"0":undefined} step={type==="number"?"0.01":undefined} required={["name","employee_code","hire_date","basic_salary"].includes(name)} className={field}/></label>)}<label>Employment framework<select name="employment_framework" className={field}><option value="mohre_mainland">MOHRE mainland</option><option value="difc">DIFC</option><option value="adgm">ADGM</option><option value="other_free_zone">Other Free Zone</option></select></label><label>Worker category<select name="worker_category" className={field}><option value="expatriate">Expatriate</option><option value="uae_national">UAE National</option><option value="gcc_national">GCC National</option></select></label><label>Contract type<select name="contract_type" className={field}><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="temporary">Temporary</option><option value="flexible">Flexible</option></select></label><Button disabled={busy}>Add UAE employee</Button></form>{!data.uaeProfiles.length?<p>No UAE profiles added.</p>:data.uaeProfiles.map(p=><div key={p.employee_id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"><p>{p.employee_code} · {p.employment_framework.replaceAll("_"," ")} · {p.worker_category.replaceAll("_"," ")} · AED {p.basic_salary}</p><Button variant="outline" disabled={busy} onClick={()=>previewUaePayroll(p.employee_id)}>Preview base pay</Button></div>)}<div className="grid gap-3 md:grid-cols-2"><form className={panel} onSubmit={e=>{e.preventDefault();createUaeRecord("main_workspace_hr_uae_pay_item_create",Object.fromEntries(new FormData(e.currentTarget)));e.currentTarget.reset();}}><h3>Variable pay item</h3><label>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{data.uaeProfiles.map(p=><option key={p.employee_id} value={p.employee_id}>{p.employee_code}</option>)}</select></label><label>Type<select name="item_type" className={field}><option value="earning">Earning</option><option value="overtime">Overtime (manual input)</option><option value="deduction">Deduction</option><option value="advance_repayment">Advance repayment</option></select></label><label>Code<input name="code" className={field} required/></label><label>Amount (AED)<input name="amount" type="number" min="0" step="0.01" className={field} required/></label><label>Effective from<input name="effective_from" type="date" className={field} required/></label><label>Effective to (optional)<input name="effective_to" type="date" className={field}/></label><label>Wage treatment<select name="taxable_or_wage_treatment" className={field}><option value="requires_review">Requires review</option><option value="basic_wage">Basic wage</option><option value="allowance">Allowance</option><option value="excluded">Excluded</option></select></label><Button disabled={busy}>Save pay item</Button></form><form className={panel} onSubmit={e=>{e.preventDefault();createUaeRecord("main_workspace_hr_uae_document_create",Object.fromEntries(new FormData(e.currentTarget)));e.currentTarget.reset();}}><h3>Employee document expiry</h3><label>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{data.uaeProfiles.map(p=><option key={p.employee_id} value={p.employee_id}>{p.employee_code}</option>)}</select></label><label>Document type<select name="document_type" className={field}><option value="passport">Passport</option><option value="emirates_id">Emirates ID</option><option value="residence_visa">Residence visa</option><option value="work_permit">Work permit</option><option value="labour_contract">Labour contract</option><option value="medical_insurance">Medical insurance</option><option value="other">Other</option></select></label><label>Issue date<input name="issue_date" type="date" className={field}/></label><label>Expiry date<input name="expiry_date" type="date" className={field}/></label><label>Issuing authority<input name="issuing_authority" className={field}/></label><Button disabled={busy}>Save document dates</Button></form></div><section className={panel}><h3>Pay items and document alerts</h3>{data.uaePayItems.map(x=><p key={x.id}>{x.code} · {x.item_type} · AED {x.amount} · {x.effective_from}</p>)}{data.uaeDocuments.map(x=>{const days=x.expiry_date?Math.ceil((new Date(x.expiry_date+"T00:00:00").getTime()-Date.now())/86400000):null;return <p key={x.id}>{x.document_type.replaceAll("_"," ")} · expires {x.expiry_date||"not recorded"} · {x.status}{days!==null&&(days<0?" · Expired":days<=30?" · Expiring within 30 days":"")}</p>;})}</section>{uaePreview&&<div className="rounded-lg bg-slate-50 p-3"><h3>UAE base-pay preview · {uaePreview.period}</h3><p>Gross AED {uaePreview.gross} · Deductions AED {uaePreview.deductions} · Net before attendance/statutory AED {uaePreview.net_before_statutory}</p><p>Gratuity estimate AED {uaePreview.estimated_gratuity}</p><p className="text-sm text-amber-700">This is not a finalized payroll: attendance adjustments and statutory deductions are not applied.</p></div>}</section>}
   <section className={panel}><h2>Attendance</h2><Button disabled={busy} onClick={()=>run("check_in")}>Check in</Button> <Button disabled={busy} onClick={()=>run("check_out")}>Check out</Button>
    {!data.attendance.length?<p>No attendance recorded.</p>:data.attendance.map(a=><p key={a.id}>{new Date(a.checked_in).toLocaleString()} · {a.checked_out?new Date(a.checked_out).toLocaleString():"Checked in"}</p>)}</section>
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
    <p>Gross {data.slips.filter(s=>s.run_id===r.id).reduce((n,s)=>n+Number(s.gross),0).toFixed(2)} · net {data.slips.filter(s=>s.run_id===r.id).reduce((n,s)=>n+Number(s.net),0).toFixed(2)} (loaded payslips)</p>
    {r.status!=="finalized"&&<Button disabled={busy} onClick={()=>run(({draft:"calculate",review:"request",awaiting_approval:"finalize"})[r.status],{run:r.id})}>{({draft:"Calculate",review:"Request payroll approval",awaiting_approval:"Finalize approved run"})[r.status]}</Button>}</div>)}</section>
  </>}</div>;
}
