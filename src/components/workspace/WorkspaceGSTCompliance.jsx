import { useCallback,useEffect,useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import WorkspaceGstr1Workbook from "./WorkspaceGstr1Workbook";
import WorkspaceIndiaComplianceRecords from "@/components/workspace/WorkspaceIndiaComplianceRecords";
import { FileSpreadsheet,Download,CalendarDays,RefreshCw,Scale } from "lucide-react";
import { gstr2bExceptionCsv, parseGstr2bCsv, parseGstr2bPortalJson } from "@/global/gstr2b-csv.js";
import { buildQrmpCalendar, qrmpCalendarCsv } from "@/global/tax/gst-qrmp-calendar.js";
import { estimateGstr3bCreditUse, gstReviewDifference, gstr1ReviewCsv } from "@/global/tax/gst-return-review.js";
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const button="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

const download=(name,content,type)=>{const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);};
const downloadJson=(name,value)=>download(name,JSON.stringify(value,null,2),"application/json");
export default function WorkspaceGSTCompliance(){
 const {user}=useAuth();const workspaceId=user?.workspace_id;
 const today=new Date();const first=new Date(today.getFullYear(),today.getMonth(),1).toISOString().slice(0,10);const last=new Date(today.getFullYear(),today.getMonth()+1,0).toISOString().slice(0,10);
 const [start,setStart]=useState(first);const [end,setEnd]=useState(last);const [data,setData]=useState({gstr1_drafts:[],gstr2b_imports:[],gstr2b_lines:[],gstr3b_worksheets:[],calendar:[]});
 const [gstr2bPreview,setGstr2bPreview]=useState(null);
 const [expenses,setExpenses]=useState([]);const [file,setFile]=useState(null);const [itcEligible,setItcEligible]=useState({});const [matches,setMatches]=useState({});const [worksheet,setWorksheet]=useState(null);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const rpc=async(name,args)=>{const {data,error}=await supabase.rpc(name,args);if(error)throw error;if(data?.ok===false)throw new Error(data.reason||"GST request failed.");return data;};
 const load=useCallback(async()=>{
  if(!workspaceId)return;const [gst,exp]=await Promise.all([
   rpc("main_workspace_list_gst_compliance",{p_workspace_id:workspaceId}),
   supabase.from("expenses").select("id,vendor,amount,date,currency_code").eq("workspace_id",workspaceId).eq("currency_code","INR").order("date",{ascending:false}).limit(200)
  ]);
  if(exp.error)throw exp.error;
  if(!["gstr1_drafts","gstr2b_lines","gstr3b_worksheets","calendar"].every(key=>Array.isArray(gst?.[key]))) {
   throw new Error("Could not load GST records. Please reload the page.");
  }
  setData(gst);setExpenses(exp.data||[]);
 },[workspaceId]);
 useEffect(()=>{if(user?.country_code==="IN"&&["admin","manager","accountant"].includes(user?.role))load().catch(e=>setError(e.message||"GST workspace module unavailable."));},[load,user?.role,user?.country_code]);
 const run=async(fn,msg,onLoaded)=>{setBusy(true);setError("");setNotice("");try{const result=await fn();setNotice(typeof msg==="function"?msg(result):msg);await load();onLoaded?.();}catch(e){setError(e.message||"Operation failed.");}finally{setBusy(false);}};
 const exportGstr1=(periodStart,periodEnd,snapshot)=>download(
  "Plivex-GSTR1-review-"+periodStart+"-"+periodEnd+".csv",gstr1ReviewCsv(snapshot),"text/csv;charset=utf-8");
 const prepare=()=>run(async()=>{
  const draft=await rpc("main_workspace_prepare_gstr1_draft",{p_workspace_id:workspaceId,p_period_start:start,p_period_end:end});
  setWorksheet(draft.snapshot);
  exportGstr1(start,end,draft.snapshot);
  await rpc("main_workspace_mark_gstr1_exported",{p_workspace_id:workspaceId,p_draft_id:draft.draft_id});
 },"GSTR-1 review CSV downloaded. Transfer the reviewed details to the GST Returns Offline Tool.");

 const preview2b=async()=>{
  setError("");
  setNotice("");
  setGstr2bPreview(null);
  if(!file || file.size>5*1024*1024){
   setError("Choose a GSTR-2B CSV or JSON file up to 5 MB.");
   return;
  }
  setBusy(true);
  try{
   const text=await file.text();
   const result=/\.json$/i.test(file.name)
    ?parseGstr2bPortalJson(text,start,end)
    :{rows:parseGstr2bCsv(text,start,end),excludedInvoices:0,excludedSections:[]};
   // Bind the parsed input and request ID to this file and period for retries.
   setGstr2bPreview({...result,file,start,end,key:crypto.randomUUID()});
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 };
 const activePreview=gstr2bPreview&&gstr2bPreview.file===file&&gstr2bPreview.start===start&&gstr2bPreview.end===end
  ?gstr2bPreview:null;
 const import2b=e=>{
  e.preventDefault();
  if(!activePreview?.rows.length)return;
  return run(async()=>{
   const result=await rpc("main_workspace_import_gstr2b",{
    p_workspace_id:workspaceId,p_period_start:start,p_period_end:end,p_file_name:file.name,
    p_rows:activePreview.rows,p_import_key:activePreview.key,
   });
   setGstr2bPreview(current=>current?.key===activePreview.key?{...current,imported:true}:current);
   return result;
  },result=>result.duplicate
   ?"This statement is already imported. Existing review decisions were preserved."
   :"GSTR-2B invoices imported. Review expense matches and eligibility before including ITC.");
 };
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
 const compute=()=>run(async()=>{
  const {snapshot}=await rpc("main_workspace_compute_gstr3b",{p_workspace_id:workspaceId,p_period_start:start,p_period_end:end});
  const preview=estimateGstr3bCreditUse(snapshot.output_tax,snapshot.eligible_itc);
  const review={...snapshot,ordinary_output_tax_credit_preview:preview};
  setWorksheet(review);
  downloadJson("Plivex-GSTR3B-worksheet-"+start+"-"+end+".json",review);
 },"GSTR-3B preparation worksheet downloaded.");
 const calendar=()=>run(()=>rpc("main_workspace_generate_gst_calendar",{p_workspace_id:workspaceId,p_period_start:start.slice(0,7)+"-01"}),"GST calendar generated.");
 if(user?.country_code!=="IN"||!["admin","manager","accountant"].includes(user?.role))return null;
 return <><section className="rounded-2xl border bg-white p-4 sm:p-5">
  <div className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">India GST returns & reconciliation</h2></div>
  <p className="mt-1 text-xs text-slate-500">India Main Workspace only. Prepare GSTR-1 review files, import GSTR-2B statements, review ITC matches and calculate a GSTR-3B worksheet. This module does not connect to GSTN or file returns.</p>
  <div className="mt-4 grid gap-2 sm:grid-cols-2"><label className="text-xs text-slate-600">Period start<input className={field+" mt-1"} type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="text-xs text-slate-600">Period end<input className={field+" mt-1"} type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
  <div className="mt-3 flex flex-wrap gap-2"><button className={button} disabled={busy||!start||!end||end<start} onClick={prepare}>Prepare & export GSTR-1</button><button className={outline} disabled={busy||!start||!end||end<start} onClick={compute}>Compute GSTR-3B worksheet</button><button className={outline} disabled={busy||!start} onClick={calendar}><CalendarDays className="mr-1 inline h-3.5 w-3.5"/>Generate monthly GST calendar</button><button className={outline} disabled={busy} onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
  <form onSubmit={import2b} className="mt-4 rounded-lg border p-3">
   <h3 className="text-sm font-semibold">Import GSTR-2B</h3>
   <p className="mt-1 text-xs text-slate-500">Use the GST Portal document JSON or a CSV with supplier_gstin, invoice_number, invoice_date, taxable_value, cgst, sgst and igst. Up to 5 MB / 5,000 invoices.</p>
   <input aria-label="GSTR-2B statement file" className={field+" mt-2"} type="file" accept=".csv,.json,text/csv,application/json" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);setGstr2bPreview(null);}}/>
   <div className="mt-2 flex flex-wrap gap-2">
    <button type="button" className={outline} disabled={busy||!file} onClick={preview2b}>Preview statement</button>
    <button className={button} disabled={busy||!activePreview?.rows.length||activePreview.imported}>Import reviewed file</button>
   </div>
   {activePreview&&<div role="status" className="mt-2 space-y-1 text-xs text-slate-700">
    <p>{activePreview.rows.length} invoice(s) {activePreview.imported?"sent to ITC review":"ready for review"}.</p>
    {activePreview.excludedInvoices>0&&<p>{activePreview.excludedInvoices} invoice(s) with unavailable or unconfirmed ITC, reverse charge or cess need separate portal review.</p>}
    {activePreview.excludedSections.length>0&&<p>Review these sections separately in the portal: {activePreview.excludedSections.join(", ")}.</p>}
   </div>}
   {activePreview?.reviewRows?.length>0&&<details className="mt-3 rounded-lg border p-3 text-xs">
    <summary className="cursor-pointer font-semibold">Review {activePreview.reviewRows.length} excluded entries</summary>
    <p className="mt-2 text-slate-600">These entries stay out of the ITC worksheet. Use the review file to check them with your accountant.</p>
    <ul className="divide-y">{activePreview.reviewRows.slice(0,25).map((row,index)=><li key={index} className="py-2">
      {[row.section.toUpperCase(),row.supplier_gstin,row.document_number,row.document_date,row.reason].filter(Boolean).join(" · ")}
    </li>)}</ul>
    <button type="button" className={outline} onClick={()=>download("Plivex-GSTR2B-review-"+activePreview.period+".csv",
      gstr2bExceptionCsv(activePreview),"text/csv;charset=utf-8")}>Download full GSTR-2B review CSV</button>
   </details>}
  </form>
  <div className="mt-4 border-t pt-3">
   <h3 className="text-sm font-semibold">GSTR-1 drafts</h3>
   <p className="mt-1 text-xs text-slate-500">Use the review CSV to cross-check the invoice register before entering return data in the <a className="underline" href="https://tutorial.gst.gov.in/downloads/invoiceuploadofflineutility.pdf" target="_blank" rel="noreferrer">GST Returns Offline Tool</a>.</p>
   {["admin","accountant"].includes(user?.role) && <WorkspaceGstr1Workbook workspaceId={workspaceId} from={start} to={end} />}
   {data.gstr1_drafts.map(d=><div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-xs">
    <span>{d.period_start} – {d.period_end} · {d.invoice_count} invoices · B2B {d.b2b_count} / B2C {d.b2c_count} · {d.status}</span>
    <div className="flex flex-wrap gap-2">
     <button className={outline} onClick={()=>exportGstr1(d.period_start,d.period_end,d.snapshot)}>Review CSV</button>
     <button className={outline} onClick={()=>downloadJson("Plivex-GSTR1-draft-"+d.period_start+".json",d.snapshot)}><Download className="mr-1 inline h-3.5 w-3.5"/>Draft JSON</button>
    </div>
   </div>)}
   {!data.gstr1_drafts.length&&<p className="text-xs text-slate-500">No GSTR-1 drafts yet.</p>}
  </div>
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
  <div className="mt-4 border-t pt-3"><h3 className="text-sm font-semibold">GSTR-3B worksheets</h3>{data.gstr3b_worksheets.map(w=><div key={w.id} className="border-b py-2 text-xs"><p className="font-semibold">{w.period_start} – {w.period_end}</p><p>Output CGST/SGST/IGST: ₹{w.output_cgst} / ₹{w.output_sgst} / ₹{w.output_igst}</p><p>Eligible ITC: ₹{w.itc_cgst} / ₹{w.itc_sgst} / ₹{w.itc_igst}</p><p>Saved same-head estimate: ₹{w.net_cgst} / ₹{w.net_sgst} / ₹{w.net_igst}</p></div>)}{!data.gstr3b_worksheets.length&&<p className="text-xs text-slate-500">No worksheets generated yet.</p>}</div>
  {data.gstr3b_worksheets[0]&&<>
    <Gstr3bCreditPreview worksheet={data.gstr3b_worksheets[0]}/>
    <Gstr3bPortalComparison key={data.gstr3b_worksheets[0].id} worksheet={data.gstr3b_worksheets[0]}/>
  </>}
  <div className="mt-4 border-t pt-3"><h3 className="text-sm font-semibold">Monthly GST filing calendar</h3>{data.calendar.map(c=><div key={c.id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-xs"><span>{c.return_type} · {c.period_start} – {c.period_end}</span><span>Due {c.due_date} · {c.status}</span></div>)}{!data.calendar.length&&<p className="text-xs text-slate-500">No GST calendar entries yet.</p>}</div>
  <QrmpCalendarPreview periodStart={start}/>
  {worksheet&&<div className="mt-4 rounded-lg border border-violet-200 bg-violet-50 p-3"><div className="flex items-center gap-2"><Scale className="h-4 w-4 text-violet-700"/><p className="text-sm font-semibold">Latest calculation snapshot</p></div><pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs">{JSON.stringify(worksheet,null,2)}</pre></div>}
  <p className="mt-4 text-xs text-slate-500">The credit allocation preview uses manually matched GSTR-2B credit against ordinary outward tax. Review opening credit balances, reversals, reverse charge and other cash-only liabilities in the GST Portal before filing.</p>
  {(error||notice)&&<p role={error?"alert":"status"} className={"mt-3 rounded-lg p-2 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section><WorkspaceIndiaComplianceRecords workspaceId={workspaceId}/></>;
}

function QrmpCalendarPreview({periodStart}){
 const [gstin,setGstin]=useState("");
 const [confirmed,setConfirmed]=useState(false);
 const [year,month]=periodStart.split("-").map(Number);
 const quarterStart=year&&month?`${year}-${String(Math.floor((month-1)/3)*3+1).padStart(2,"0")}-01`:"";
 const result=confirmed?buildQrmpCalendar(gstin,quarterStart):null;
 return <details className="mt-3 rounded-lg border p-3 text-xs">
  <summary className="cursor-pointer font-semibold">QRMP calendar and monthly payments</summary>
  <p className="my-2 text-slate-600">Select any month in the quarter above. Use the GSTIN whose quarterly filing frequency you confirmed on the GST Portal.</p>
  <label className="block max-w-xs text-slate-700">Registered GSTIN
   <input className={field+" mt-1"} value={gstin} maxLength={15} autoComplete="off"
    onChange={e=>{setGstin(e.target.value);setConfirmed(false);}}/>
  </label>
  <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={confirmed}
   onChange={e=>setConfirmed(e.target.checked)}/>This registration is on QRMP for this quarter</label>
  {result&&!result.ok&&<p role="alert" className="mt-2 text-red-700">{result.message}</p>}
  {result?.ok&&<>
   <p className="mt-3 font-medium">{result.stateName} · {result.quarterStart} – {result.quarterEnd}</p>
   <ul className="mt-1 divide-y">{result.items.map(item=><li key={item.form+item.periodStart} className="flex flex-wrap justify-between gap-2 py-2">
    <span>{item.form} · {item.periodStart} – {item.periodEnd}</span><span>{item.dueDate} · {item.requirement}</span>
   </li>)}</ul>
   <p className="my-2 text-slate-600">Standard deadlines. Check the GST Portal for extensions and actual payment requirements.</p>
   <button type="button" className={outline} onClick={()=>download(`Plivex-QRMP-${result.quarterStart}.csv`,qrmpCalendarCsv(result.items),"text/csv;charset=utf-8")}>Download QRMP calendar</button>
  </>}
 </details>;
}

function Gstr3bCreditPreview({worksheet}){
 const heads=["igst","cgst","sgst"];
 const output=Object.fromEntries(heads.map(head=>[head,worksheet[`output_${head}`]]));
 const input=Object.fromEntries(heads.map(head=>[head,worksheet[`itc_${head}`]]));
 const preview=estimateGstr3bCreditUse(output,input);
 if(!preview)return null;
 return <div className="mt-3 rounded-lg border p-3 text-xs">
  <h4 className="font-semibold">Ordinary outward tax after matched credit</h4>
  <table className="mt-2 w-full text-left tabular-nums">
   <thead><tr className="border-b text-slate-600"><th className="py-1" scope="col">Tax head</th><th scope="col">Remaining tax</th><th scope="col">Unused matched credit</th></tr></thead>
   <tbody>{heads.map(head=><tr key={head}><th className="py-1 font-medium" scope="row">{head.toUpperCase()}</th><td>₹{preview.remaining_output_tax[head]}</td><td>₹{preview.unused_matched_itc[head]}</td></tr>)}</tbody>
  </table>
 </div>;
}

function Gstr3bPortalComparison({worksheet}){
 const [portal,setPortal]=useState({});
 return <details className="mt-3 rounded-lg border p-3 text-xs">
  <summary className="cursor-pointer font-semibold">Compare latest worksheet with GST Portal</summary>
  <p className="my-2 text-slate-600">{worksheet.period_start} – {worksheet.period_end}. Enter the corresponding output liability and eligible ITC from the portal for this period.</p>
  <div className="grid gap-2 sm:grid-cols-3">
   {["output","itc"].flatMap(group=>["cgst","sgst","igst"].map(tax=>{
    const key=group+"_"+tax;
    const difference=gstReviewDifference(worksheet[key],portal[key]);
    return <label key={key} className="text-slate-700">
     {group==="output"?"Output":"Eligible ITC"} {tax.toUpperCase()}
     <input className={field+" mt-1"} inputMode="decimal" value={portal[key]??""} onChange={e=>setPortal(v=>({...v,[key]:e.target.value}))}/>
     {difference!==null&&<span className={difference==="0.0000"?"text-emerald-700":"text-amber-800"}>Plivex minus portal ₹{difference}</span>}
    </label>;
   }))}
  </div>
 </details>;
}
