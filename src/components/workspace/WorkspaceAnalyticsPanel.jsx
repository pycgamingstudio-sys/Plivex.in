import { Link } from "react-router-dom";
import { useCallback,useEffect,useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { buildBusinessHealthScore,buildInvoiceAuditFindings,buildExpenseDuplicateCandidates,buildInventoryReorderSuggestions } from "@/global/analytics/business-insights";
import { BarChart3,RefreshCw,Save,Trash2 } from "lucide-react";
import WorkspaceOperationalInsights from "@/components/workspace/WorkspaceOperationalInsights";
const input="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const button="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const METRICS=[["invoice_count","Invoice count"],["invoice_total","Invoice total"],["expense_total","Expense total"],["lead_count","Lead count"],["lead_value","Lead value"],["low_stock_count","Low-stock items"]];
const startDate=days=>{const d=new Date();d.setDate(d.getDate()-days);return d.toISOString().slice(0,10);};
const monthValue=offset=>{const now=new Date();const d=new Date(Date.UTC(now.getFullYear(),now.getMonth()+offset,1));return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}`;};
const monthStart=value=>value+"-01";
const monthEnd=value=>{const [year,month]=value.split("-").map(Number);return new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);};
export default function WorkspaceAnalyticsPanel(){
 const {user}=useAuth();const workspaceId=user?.workspace_id;
 const [reports,setReports]=useState([]);const [reportName,setReportName]=useState("");const [metrics,setMetrics]=useState(["invoice_count","invoice_total","expense_total"]);const [groupBy,setGroupBy]=useState("month");const [days,setDays]=useState("90");const [rows,setRows]=useState([]);
 const [forecast,setForecast]=useState({rows:[],method:""});const [sales,setSales]=useState([]);
  const [forecastFrom,setForecastFrom]=useState(monthValue(0));const [forecastTo,setForecastTo]=useState(monthValue(2));const [forecastCurrency,setForecastCurrency]=useState("all");
  const [bankPositions,setBankPositions]=useState([]);const [fxPositions,setFxPositions]=useState([]);const [sourceEvents,setSourceEvents]=useState([]);const [forecastRunId,setForecastRunId]=useState("");

 const [healthReview,setHealthReview]=useState(null);const [reviewBusy,setReviewBusy]=useState(false);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const rpc=async(name,args)=>{const {data,error}=await supabase.rpc(name,args);if(error)throw error;if(data?.ok===false)throw new Error(data.reason||"Analytics request failed.");return data;};
  const fetchTreasuryForecast=useCallback(async(mode="preview")=>{
   if(!workspaceId)return null;
   const result=await rpc("main_workspace_run_treasury_forecast",{
    p_workspace_id:workspaceId,p_from:monthStart(forecastFrom),p_to:monthEnd(forecastTo),
    p_currency_code:forecastCurrency==="all"?null:forecastCurrency,p_mode:mode
   });
   setForecast({rows:result.forecast||[],method:result.method||""});
   setBankPositions(result.bank_positions||[]);setFxPositions(result.fx_positions||[]);
   setSourceEvents(result.source_events||[]);setForecastRunId(result.run_id||"");
   return result;
  },[workspaceId,forecastFrom,forecastTo,forecastCurrency]);
  const load=useCallback(async()=>{
   if(!workspaceId)return;
   const [r,s]=await Promise.all([
    rpc("main_workspace_list_custom_reports",{p_workspace_id:workspaceId}),
    rpc("main_workspace_sales_analytics",{p_workspace_id:workspaceId})
   ]);
   setReports(r.reports||[]);setSales(s.sales||[]);
   await fetchTreasuryForecast("preview");
  },[workspaceId,fetchTreasuryForecast]);
 useEffect(()=>{if(["admin","manager","accountant"].includes(user?.role))load().catch(e=>setError(e.message));},[load,user?.role]);
 const toggleMetric=m=>setMetrics(v=>v.includes(m)?v.filter(x=>x!==m):[...v,m]);
  const runTreasuryForecast=async(mode)=>{setBusy(true);setError("");setNotice("");try{const result=await fetchTreasuryForecast(mode);setNotice(mode==="run"?"Treasury forecast run saved with an audit record.":"Treasury forecast preview refreshed.");if(mode==="run"&&result?.run_id)setForecastRunId(result.run_id);}catch(problem){setError(problem.message||"Treasury forecast could not be generated.");}finally{setBusy(false);}};
 const runReport=async(config={metrics,groupBy,days:Number(days)})=>{
  const since=startDate(config.days);const [i,e,l,st]=await Promise.all([
   supabase.from("invoices").select("issue_date,total,currency,status,is_draft").eq("workspace_id",workspaceId).gte("issue_date",since).eq("is_draft",false).not("status","in","(cancelled,void,draft)"),
   supabase.from("expenses").select("date,amount,currency_code,category,status").eq("workspace_id",workspaceId).gte("date",since).neq("status","cancelled"),
   supabase.from("leads").select("created_at,value,currency_code,stage").eq("workspace_id",workspaceId).gte("created_at",since+"T00:00:00"),
   supabase.from("stock").select("quantity,low_stock").eq("workspace_id",workspaceId)
  ]);
  for(const x of [i,e,l,st])if(x.error)throw x.error;
  const map=new Map();const row=(group,currency="—")=>{const key=group+"||"+currency;if(!map.has(key))map.set(key,{group,currency,invoice_count:0,invoice_total:0,expense_total:0,lead_count:0,lead_value:0,low_stock_count:0});return map.get(key);};
  if(config.metrics.includes("invoice_count")||config.metrics.includes("invoice_total"))for(const x of i.data||[]){const group=config.groupBy==="month"?String(x.issue_date||"").slice(0,7):"All";const r=row(group,x.currency||"UNK");if(config.metrics.includes("invoice_count"))r.invoice_count++;if(config.metrics.includes("invoice_total"))r.invoice_total+=Number(x.total||0);}
  if(config.metrics.includes("expense_total"))for(const x of e.data||[]){const group=config.groupBy==="month"?String(x.date||"").slice(0,7):config.groupBy==="category"?(x.category||"Uncategorised"):"All";row(group,x.currency_code||"UNK").expense_total+=Number(x.amount||0);}
  if(config.metrics.includes("lead_count")||config.metrics.includes("lead_value"))for(const x of l.data||[]){const group=config.groupBy==="month"?String(x.created_at||"").slice(0,7):config.groupBy==="stage"?(x.stage||"New"):"All";const r=row(group,x.currency_code||"UNK");if(config.metrics.includes("lead_count"))r.lead_count++;if(config.metrics.includes("lead_value"))r.lead_value+=Number(x.value||0);}
  if(config.metrics.includes("low_stock_count")){const count=(st.data||[]).filter(x=>Number(x.quantity)<=Number(x.low_stock)).length;row("All","—").low_stock_count=count;}
  setRows([...map.values()].sort((a,b)=>a.group.localeCompare(b.group)||a.currency.localeCompare(b.currency)));
 };
 const run=async(fn,msg)=>{setBusy(true);setError("");setNotice("");try{await fn();setNotice(msg);await load();}catch(e){setError(e.message||"Operation failed.");}finally{setBusy(false);}};
 const save=()=>run(async()=>{await rpc("main_workspace_save_custom_report",{p_workspace_id:workspaceId,p_report_name:reportName,p_metrics:metrics,p_group_by:groupBy,p_date_window_days:Number(days)});setReportName("");},"Custom report saved.");
 const deleteReport=id=>run(()=>rpc("main_workspace_delete_custom_report",{p_workspace_id:workspaceId,p_report_id:id}),"Saved report deleted.");

 const runHealthReview=async()=>{
  if(!workspaceId)return;
  setReviewBusy(true);setError("");setNotice("");
  try{
   const [settingsResult,invoicesResult,expensesResult,stockResult]=await Promise.all([
    supabase.from("workspace_settings").select("currency_code").eq("workspace_id",workspaceId).maybeSingle(),
    supabase.from("invoices").select("id,number,total,currency,status,is_draft,issue_date,due_date,client_name").eq("workspace_id",workspaceId).eq("is_draft",false).limit(1000),
    supabase.from("expenses").select("id,vendor,date,amount,currency_code,status").eq("workspace_id",workspaceId).limit(1000),
    supabase.from("stock").select("id,name,quantity,low_stock").eq("workspace_id",workspaceId).limit(1000)
   ]);
   for(const result of [settingsResult,invoicesResult,expensesResult,stockResult])if(result.error)throw result.error;
   const currency=String(settingsResult.data?.currency_code||"").toUpperCase();
   const invoices=invoicesResult.data||[],expenses=expensesResult.data||[],stock=stockResult.data||[];
   setHealthReview({
    summary:buildBusinessHealthScore({invoices,expenses,stock,currency,isPaid:x=>String(x.status||"").toLowerCase()==="paid"}),
    invoiceFindings:buildInvoiceAuditFindings({invoices}),
    expenseDuplicates:buildExpenseDuplicateCandidates({expenses}),
    reorderSuggestions:buildInventoryReorderSuggestions({items:stock})
   });
  }catch(error){setError(error.message||"Business health review failed.");}
  finally{setReviewBusy(false);}
 };
 if(!["admin","manager","accountant"].includes(user?.role))return null;
 return <section className="rounded-2xl border bg-white p-4 sm:p-5">
  <div className="flex items-center gap-2"><BarChart3 className="h-5 w-5 text-blue-700"/><h2 className="font-semibold">Business intelligence & cash-flow analytics</h2></div>
  <p className="mt-1 text-xs text-slate-500">Build saved reports from Workspace invoices, expenses, leads and stock. Amounts stay grouped by currency; no FX totals are mixed.</p>
  <Link className="text-[#123BB0] underline" to="/workspace/financial-intelligence">Financial Intelligence and budgets</Link>
  <WorkspaceOperationalInsights/>
  <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50/40 p-3">
   <div className="flex flex-wrap items-center justify-between gap-2">
    <div><h3 className="text-sm font-semibold text-slate-900">Business health & data-quality review</h3><p className="mt-1 text-xs text-slate-600">Currency-scoped operational signals and review candidates. Nothing is changed automatically.</p></div>
    <button className={button} disabled={reviewBusy||busy} onClick={runHealthReview}>{reviewBusy?"Reviewing…":"Run health review"}</button>
   </div>
   {healthReview&&<div className="mt-3 space-y-3">
    <div className="flex items-baseline gap-2"><strong className="text-2xl tabular-nums">{healthReview.summary.score??"—"}</strong><span className="text-xs text-slate-600">/100 operational health · {healthReview.summary.currency||"currency unavailable"}</span></div>
    <div className="grid gap-2 sm:grid-cols-2">{healthReview.summary.dimensions.map(d=><div key={d.key} className="rounded-lg bg-white p-2"><div className="flex justify-between gap-2 text-xs"><span>{d.label}</span><strong>{d.score}/100</strong></div><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-600" style={{width:d.score+"%"}}/></div></div>)}</div>
    <div className="grid gap-2 sm:grid-cols-3 text-xs">
     <div className="rounded-lg bg-white p-2"><strong>{healthReview.invoiceFindings.length}</strong><div className="text-slate-500">Invoice review flags</div></div>
     <div className="rounded-lg bg-white p-2"><strong>{healthReview.expenseDuplicates.length}</strong><div className="text-slate-500">Possible duplicate expense groups</div></div>
     <div className="rounded-lg bg-white p-2"><strong>{healthReview.reorderSuggestions.length}</strong><div className="text-slate-500">Reorder suggestions</div></div>
    </div>
    <p className="text-[11px] text-slate-500">{healthReview.summary.caveat}</p>
   </div>}
  </div>
  <div className="mt-4 grid gap-2 sm:grid-cols-3"><input className={input} placeholder="Report name" value={reportName} onChange={e=>setReportName(e.target.value)}/><select className={input} value={groupBy} onChange={e=>setGroupBy(e.target.value)}><option value="month">Group by month</option><option value="category">Group by expense category</option><option value="stage">Group by lead stage</option></select><select className={input} value={days} onChange={e=>setDays(e.target.value)}><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="180">Last 6 months</option><option value="365">Last 12 months</option></select></div>
  <div className="mt-3 flex flex-wrap gap-3">{METRICS.map(([m,label])=><label key={m} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={metrics.includes(m)} onChange={()=>toggleMetric(m)}/>{label}</label>)}</div>
  <div className="mt-3 flex flex-wrap gap-2"><button className={button} disabled={busy||!metrics.length} onClick={()=>run(()=>runReport(),"Custom report generated.")}>Run report</button><button className={outline} disabled={busy||!reportName.trim()||!metrics.length} onClick={save}><Save className="mr-1 inline h-3.5 w-3.5"/>Save report</button><button className={outline} disabled={busy} onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
  <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[540px] text-left text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2">Group</th><th>Currency</th>{metrics.map(m=><th key={m} className="text-right">{m.replaceAll("_"," ")}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-b"><td className="py-2">{r.group}</td><td>{r.currency}</td>{metrics.map(m=><td key={m} className="text-right tabular-nums">{Number(r[m]||0).toLocaleString(undefined,{maximumFractionDigits:2})}</td>)}</tr>)}{!rows.length&&<tr><td colSpan={metrics.length+2} className="py-4 text-center text-slate-500">Run a report to see results.</td></tr>}</tbody></table></div>
  <div className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">Saved reports</h3><div className="mt-2 space-y-2">{reports.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-xs"><button className="text-left font-semibold text-violet-700" onClick={()=>{setMetrics(r.metrics);setGroupBy(r.group_by);setDays(String(r.date_window_days));run(()=>runReport({metrics:r.metrics,groupBy:r.group_by,days:r.date_window_days}),"Saved report loaded.");}}>{r.report_name} · {r.group_by} · {r.date_window_days} days</button><button className={outline} disabled={busy} onClick={()=>deleteReport(r.id)}><Trash2 className="h-3.5 w-3.5"/></button></div>)}{!reports.length&&<p className="text-xs text-slate-500">No saved reports yet.</p>}</div></div>
   <div className="mt-5 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Cash & treasury forecast</h3><p className="mt-1 text-xs text-slate-500">Select a monthly range, review source positions and events, preview assumptions, then save an auditable run.</p></div>{forecastRunId&&<span className="text-[10px] text-slate-500">Run {forecastRunId.slice(0,8)}</span>}</div>
    <div className="mt-3 grid gap-2 sm:grid-cols-4">
     <label className="text-xs">From month<input className={input+" mt-1"} type="month" value={forecastFrom} onChange={e=>setForecastFrom(e.target.value)}/></label>
     <label className="text-xs">To month<input className={input+" mt-1"} type="month" min={forecastFrom} value={forecastTo} onChange={e=>setForecastTo(e.target.value)}/></label>
     <label className="text-xs">Currency<select className={input+" mt-1"} value={forecastCurrency} onChange={e=>setForecastCurrency(e.target.value)}><option value="all">All currencies (separate)</option>{[...new Set([...forecast.rows.map(row=>row.currency),...bankPositions.map(row=>row.currency_code),...fxPositions.map(row=>row.functional_currency)])].filter(Boolean).sort().map(code=><option key={code}>{code}</option>)}</select></label>
     <div className="flex items-end gap-2"><button type="button" className={outline+" flex-1"} disabled={busy||!forecastFrom||!forecastTo||forecastTo<forecastFrom} onClick={()=>runTreasuryForecast("preview")}>Preview</button><button type="button" className={button+" flex-1"} disabled={busy||!forecastFrom||!forecastTo||forecastTo<forecastFrom} onClick={()=>runTreasuryForecast("run")}>Run forecast</button></div>
    </div>
    {forecast.method&&<p className="mt-2 rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">{forecast.method}</p>}
    <h4 className="mt-4 text-xs font-semibold">Current source positions</h4>
    <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[560px] text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2 text-left">Bank / account</th><th>Last 4</th><th>Currency</th><th className="text-right">Current position</th></tr></thead><tbody>{bankPositions.map(position=><tr key={position.id} className="border-b"><td className="py-2">{position.bank_name} · {position.account_name}</td><td>{position.account_last4||"—"}</td><td>{position.currency_code}</td><td className="text-right tabular-nums">{Number(position.current_balance).toLocaleString(user?.locale_code||"en-IN",{maximumFractionDigits:2})}</td></tr>)}</tbody></table>{!bankPositions.length&&<p className="py-3 text-xs text-slate-500">No active bank positions. Add and link a bank account in Banking & Accounting to include current cash.</p>}</div>
    <h4 className="mt-4 text-xs font-semibold">Foreign-currency positions</h4>
    <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[520px] text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2 text-left">Reference</th><th>Asset</th><th>Foreign</th><th>Functional</th><th className="text-right">Carrying value</th></tr></thead><tbody>{fxPositions.map(position=><tr key={position.id} className="border-b"><td className="py-2">{position.reference}</td><td>{position.asset_type}</td><td>{position.foreign_currency} · {position.opening_foreign_minor}</td><td>{position.functional_currency}</td><td className="text-right tabular-nums">{position.opening_carrying_minor}</td></tr>)}</tbody></table>{!fxPositions.length&&<p className="py-3 text-xs text-slate-500">No foreign-currency asset positions are registered for this range.</p>}</div>
    <h4 className="mt-4 text-xs font-semibold">Forecast by month and currency</h4>
    <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[900px] text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2 text-left">Month</th><th>Currency</th><th className="text-right">Current cash</th><th className="text-right">Receivables</th><th className="text-right">Payables</th><th className="text-right">Projected expenses</th><th className="text-right">Net estimate</th><th className="text-right">Closing position</th></tr></thead><tbody>{forecast.rows.map(row=><tr key={row.month+"-"+row.currency} className="border-b"><td className="py-2">{String(row.month).slice(0,7)}</td><td>{row.currency}</td>{[row.current_bank_position,row.expected_receivables,row.expected_payables,row.projected_expenses,row.projected_net,row.projected_closing_position].map((value,index)=><td key={index} className="text-right tabular-nums">{value==null?"—":Number(value).toLocaleString(user?.locale_code||"en-IN",{maximumFractionDigits:2})}</td>)}</tr>)}</tbody></table>{!forecast.rows.length&&<p className="py-3 text-xs text-slate-500">No forecast events or expense history in this window. Add invoices, expenses, bank positions or purchase commitments to build a source-backed forecast.</p>}</div>
    <h4 className="mt-4 text-xs font-semibold">Source events</h4>
    <div className="mt-2 max-h-64 overflow-auto rounded-lg border"><table className="w-full min-w-[680px] text-xs"><thead className="sticky top-0 bg-slate-50"><tr><th className="py-2 text-left">Date</th><th>Type</th><th>Reference</th><th>Currency</th><th className="text-right">Amount</th><th>Status</th></tr></thead><tbody>{sourceEvents.slice(0,100).map((event,index)=><tr key={event.reference+"-"+event.date+"-"+index} className="border-t"><td className="py-2">{event.date}</td><td>{String(event.type||event.event_type||"event").replaceAll("_"," ")}</td><td>{event.reference||"—"}</td><td>{event.currency||"—"}</td><td className="text-right tabular-nums">{event.amount==null?"—":Number(event.amount).toLocaleString(user?.locale_code||"en-IN",{maximumFractionDigits:2})}</td><td>{event.status||"—"}</td></tr>)}</tbody></table>{!sourceEvents.length&&<p className="p-3 text-xs text-slate-500">No source events found for this period.</p>}</div>
    {sourceEvents.length>100&&<p className="mt-1 text-[10px] text-slate-500">Showing first 100 of {sourceEvents.length} source events.</p>}
   </div>
  <div className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">Six-month sales analytics</h3><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[500px] text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2">Month</th><th>Currency</th><th className="text-right">Invoices</th><th className="text-right">Sales</th><th className="text-right">Paid</th><th className="text-right">Open</th></tr></thead><tbody>{sales.map((r,i)=><tr key={i} className="border-b"><td className="py-2">{String(r.month).slice(0,7)}</td><td>{r.currency}</td><td className="text-right">{r.invoice_count}</td><td className="text-right">{Number(r.sales_total).toLocaleString()}</td><td className="text-right">{r.paid_count}</td><td className="text-right">{r.open_count}</td></tr>)}</tbody></table></div></div>
  {(error||notice)&&<p role={error?"alert":"status"} className={"mt-3 rounded-lg p-2 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section>;
}
