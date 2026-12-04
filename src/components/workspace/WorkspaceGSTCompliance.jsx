import { useCallback,useEffect,useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import WorkspaceIndiaComplianceRecords from "@/components/workspace/WorkspaceIndiaComplianceRecords";
import { FileSpreadsheet,Download,CalendarDays,RefreshCw,Scale } from "lucide-react";
import { parseGstr2bCsv } from "@/global/gstr2b-csv.js";
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const button="rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

const downloadJson=(name,data)=>{const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);};
export default function WorkspaceGSTCompliance(){
 const {user}=useAuth();const workspaceId=user?.workspace_id;
 const today=new Date();const first=new Date(today.getFullYear(),today.getMonth(),1).toISOString().slice(0,10);const last=new Date(today.getFullYear(),today.getMonth()+1,0).toISOString().slice(0,10);
 const [start,setStart]=useState(first);const [end,setEnd]=useState(last);const [data,setData]=useState({gstr1_drafts:[],gstr2b_imports:[],gstr2b_lines:[],gstr3b_worksheets:[],calendar:[]});
 const [expenses,setExpenses]=useState([]);const [file,setFile]=useState(null);const [itcEligible,setItcEligible]=useState({});const [matches,setMatches]=useState({});const [worksheet,setWorksheet]=useState(null);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const rpc=async(name,args)=>{const {data,error}=await supabase.rpc(name,args);if(error)throw error;if(data?.ok===false)throw new Error(data.reason||"GST request failed.");return data;};
 const load=useCallback(async()=>{
  if(!workspaceId)return;const [gst,exp]=await Promise.all([
   rpc("main_workspace_list_gst_compliance",{p_workspace_id:workspaceId}),
   supabase.from("expenses").select("id,vendor,amount,date,currency_code").eq("workspace_id",workspaceId).eq("currency_code","INR").order("date",{ascending:false}).limit(200)
  ]);
  if(exp.error)throw exp.error;setData(gst);setExpenses(exp.data||[]);
 },[workspaceId]);
 useEffect(()=>{if(user?.country_code==="IN"&&["admin","manager","accountant"].includes(user?.role))load().catch(e=>setError(e.message||"GST workspace module unavailable."));},[load,user?.role,user?.country_code]);
 const run=async(fn,msg,onLoaded)=>{setBusy(true);setError("");setNotice("");try{await fn();setNotice(msg);await load();onLoaded?.();}catch(e){setError(e.message||"Operation failed.");}finally{setBusy(false);}};
 const prepare=()=>run(async()=>{const d=await rpc("main_workspace_prepare_gstr1_draft",{p_workspace_id:workspaceId,p_period_start:start,p_period_end:end});setWorksheet(d.snapshot);downloadJson("Plivex-GSTR1-"+start+"-"+end+".json",d.snapshot);await rpc("main_workspace_mark_gstr1_exported",{p_workspace_id:workspaceId,p_draft_id:d.draft_id});},"GSTR-1 draft generated and JSON export downloaded. It is not filed with GSTN.");
 const import2b=e=>{e.preventDefault();if(!file){setError("Choose the GSTR-2B CSV file.");return;}if(file.size>5*1024*1024){setError("CSV file must be 5 MB or smaller.");return;}return run(async()=>{const rows=parseGstr2bCsv(await file.text(),start,end);await rpc("main_workspace_import_gstr2b",{p_workspace_id:workspaceId,p_period_start:start,p_period_end:end,p_file_name:file.name,p_rows:rows,p_import_key:crypto.randomUUID()});setFile(null);},"GSTR-2B statement imported. Review and match each line before including ITC.");};
 const match=(lineId,expenseId,eligible)=>run(async()=>{
  await rpc("main_workspace_match_gstr2b_line",{
   p_workspace_id:workspaceId,
   p_line_id:lineId,
   p_expense_id:expenseId || null,
   p_itc_eligible:eligible,
  });
 },"GSTR-2B line reviewed.",()=>{
  setMatches(({[lineId]: _saved, ...drafts})=>drafts);
  setItcEligible(({[lineId]: _saved, ...drafts})=>drafts);
 });
 const compute=()=>run(async()=>{const d=await rpc("main_workspace_compute_gstr3b",{p_workspace_id:workspaceId,p_period_start:start,p_period_end:end});setWorksheet(d.snapshot);downloadJson("Plivex-GSTR3B-worksheet-"+start+"-"+end+".json",d.snapshot);},"GSTR-3B worksheet generated and exported. It is an estimate, not a filed return.");
 const calendar=()=>run(()=>rpc("main_workspace_generate_gst_calendar",{p_workspace_id:workspaceId,p_period_start:start.slice(0,7)+"-01"}),"GST calendar generated.");
 if(user?.country_code!=="IN"||!["admin","manager","accountant"].includes(user?.role))return null;
 return <><section className="rounded-2xl border bg-white p-4 sm:p-5">
  <div className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">India GST returns & reconciliation</h2></div>
  <p className="mt-1 text-xs text-slate-500">India Main Workspace only. Prepare GSTR-1 JSON, import GSTR-2B CSV, manually review ITC matches and calculate a GSTR-3B worksheet. This module does not connect to GSTN or file returns.</p>
  <div className="mt-4 grid gap-2 sm:grid-cols-2"><label className="text-xs text-slate-600">Period start<input className={field+" mt-1"} type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="text-xs text-slate-600">Period end<input className={field+" mt-1"} type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
  <div className="mt-3 flex flex-wrap gap-2"><button className={button} disabled={busy||!start||!end||end<start} onClick={prepare}>Prepare & export GSTR-1</button><button className={outline} disabled={busy||!start||!end||end<start} onClick={compute}>Compute GSTR-3B worksheet</button><button className={outline} disabled={busy||!start} onClick={calendar}><CalendarDays className="mr-1 inline h-3.5 w-3.5"/>Generate GST calendar</button><button className={outline} disabled={busy} onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
  <form onSubmit={import2b} className="mt-4 rounded-lg border p-3"><h3 className="text-sm font-semibold">Import GSTR-2B CSV</h3><p className="mt-1 text-xs text-slate-500">Required headers: supplier_gstin, invoice_number, invoice_date (YYYY-MM-DD), taxable_value, cgst, sgst, igst. Up to 5 MB / 5,000 rows.</p><input className={field+" mt-2"} type="file" accept=".csv,text/csv" onChange={e=>setFile(e.target.files?.[0]||null)}/><button className={button+" mt-2"} disabled={busy||!file}>Import GSTR-2B</button></form>
  <div className="mt-4 border-t pt-3"><h3 className="text-sm font-semibold">GSTR-1 drafts</h3>{data.gstr1_drafts.map(d=><div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-xs"><span>{d.period_start} – {d.period_end} · {d.invoice_count} invoices · B2B {d.b2b_count} / B2C {d.b2c_count} · {d.status}</span><button className={outline} onClick={()=>downloadJson("Plivex-GSTR1-"+d.period_start+".json",d.snapshot)}><Download className="mr-1 inline h-3.5 w-3.5"/>Download JSON</button></div>)}{!data.gstr1_drafts.length&&<p className="text-xs text-slate-500">No GSTR-1 drafts yet.</p>}</div>
  <div className="mt-4 border-t pt-3">
   <h3 className="text-sm font-semibold">GSTR-2B imported lines & ITC review</h3>
   <div className="mt-2 space-y-2">
    {data.gstr2b_lines.map(line=>{
     const expenseId=matches[line.id]??line.matched_expense_id??"";
     const eligible=itcEligible[line.id]??line.itc_eligible??false;
     return <div key={line.id} className="rounded-lg border p-3">
      <div className="flex flex-wrap justify-between gap-2 text-xs"><span className="font-semibold">{line.supplier_gstin} · {line.invoice_number} · {line.invoice_date}</span><span>{line.match_status} · Tax ₹{Number(line.total_tax).toLocaleString()}</span></div>
      <p className="mt-1 text-xs text-slate-500">Taxable ₹{Number(line.taxable_value).toLocaleString()} · CGST ₹{line.cgst} · SGST ₹{line.sgst} · IGST ₹{line.igst}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
       <select aria-label="Matching expense" className={field} value={expenseId} disabled={busy} onChange={e=>setMatches(v=>({...v,[line.id]:e.target.value}))}>
        <option value="">Select matching expense (optional)</option>
        {expenseId&&!expenses.some(x=>x.id===expenseId)&&<option value={expenseId}>Previously matched expense</option>}
        {expenses.map(x=><option key={x.id} value={x.id}>{x.vendor||"Expense"} · ₹{x.amount} · {x.date}</option>)}
       </select>
       <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={eligible} disabled={busy} onChange={e=>setItcEligible(v=>({...v,[line.id]:e.target.checked}))}/> ITC eligible</label>
       <button className={outline} disabled={busy} onClick={()=>match(line.id,expenseId,eligible)}>Save review</button>
      </div>
     </div>;
    })}
    {!data.gstr2b_lines.length&&<p className="text-xs text-slate-500">No GSTR-2B lines imported yet.</p>}
   </div>
  </div>
  <div className="mt-4 border-t pt-3"><h3 className="text-sm font-semibold">GSTR-3B worksheets</h3>{data.gstr3b_worksheets.map(w=><div key={w.id} className="border-b py-2 text-xs"><p className="font-semibold">{w.period_start} – {w.period_end}</p><p>Output CGST/SGST/IGST: ₹{w.output_cgst} / ₹{w.output_sgst} / ₹{w.output_igst}</p><p>Eligible ITC: ₹{w.itc_cgst} / ₹{w.itc_sgst} / ₹{w.itc_igst}</p><p>Net estimate: ₹{w.net_cgst} / ₹{w.net_sgst} / ₹{w.net_igst}</p></div>)}{!data.gstr3b_worksheets.length&&<p className="text-xs text-slate-500">No worksheets generated yet.</p>}</div>
  <div className="mt-4 border-t pt-3"><h3 className="text-sm font-semibold">GST filing calendar</h3>{data.calendar.map(c=><div key={c.id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-xs"><span>{c.return_type} · {c.period_start} – {c.period_end}</span><span>Due {c.due_date} · {c.status}</span></div>)}{!data.calendar.length&&<p className="text-xs text-slate-500">No GST calendar entries yet.</p>}</div>
  {worksheet&&<div className="mt-4 rounded-lg border border-violet-200 bg-violet-50 p-3"><div className="flex items-center gap-2"><Scale className="h-4 w-4 text-violet-700"/><p className="text-sm font-semibold">Latest calculation snapshot</p></div><pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs">{JSON.stringify(worksheet,null,2)}</pre></div>}
  <p className="mt-4 text-xs text-slate-500">Important: GSTR-3B worksheet uses only manually matched, ITC-eligible GSTR-2B lines and calculates tax-head-wise estimates without GSTN cross-head utilisation rules. Verify the figures and applicable due dates with a qualified GST professional before filing.</p>
  {(error||notice)&&<p role={error?"alert":"status"} className={"mt-3 rounded-lg p-2 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section><WorkspaceIndiaComplianceRecords workspaceId={workspaceId}/></>;
}
