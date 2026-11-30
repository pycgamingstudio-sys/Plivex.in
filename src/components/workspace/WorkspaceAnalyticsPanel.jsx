import { useCallback,useEffect,useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { AlertTriangle,BarChart3,CheckCircle2,RefreshCw,Save,Trash2 } from "lucide-react";
import { buildWorkspaceOperationalInsights } from "@/global/analytics/operational-insights.js";
const input="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const button="rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const METRICS=[["invoice_count","Invoice count"],["invoice_total","Invoice total"],["expense_total","Expense total"],["lead_count","Lead count"],["lead_value","Lead value"],["low_stock_count","Low-stock items"]];
const startDate=days=>{const d=new Date();d.setDate(d.getDate()-days);return d.toISOString().slice(0,10);};
export default function WorkspaceAnalyticsPanel(){
 const {user}=useAuth();const workspaceId=user?.workspace_id;
 const [reports,setReports]=useState([]);const [reportName,setReportName]=useState("");const [metrics,setMetrics]=useState(["invoice_count","invoice_total","expense_total"]);const [groupBy,setGroupBy]=useState("month");const [days,setDays]=useState("90");const [rows,setRows]=useState([]);
 const [forecast,setForecast]=useState([]);const [sales,setSales]=useState([]);
 const [insights,setInsights]=useState([]);const [insightsBusy,setInsightsBusy]=useState(false);const [insightsError,setInsightsError]=useState("");const [insightsCoverageWarning,setInsightsCoverageWarning]=useState("");const [insightsUpdatedAt,setInsightsUpdatedAt]=useState("");
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const rpc=async(name,args)=>{const {data,error}=await supabase.rpc(name,args);if(error)throw error;if(data?.ok===false)throw new Error(data.reason||"Analytics request failed.");return data;};
 const load=useCallback(async()=>{
  if(!workspaceId)return;
  const [r,c,s]=await Promise.all([
   rpc("main_workspace_list_custom_reports",{p_workspace_id:workspaceId}),
   rpc("main_workspace_cashflow_forecast",{p_workspace_id:workspaceId}),
   rpc("main_workspace_sales_analytics",{p_workspace_id:workspaceId})
  ]);
  setReports(r.reports||[]);setForecast(c.forecast||[]);setSales(s.sales||[]);
 },[workspaceId]);
 useEffect(()=>{if(["admin","manager","accountant"].includes(user?.role))load().catch(e=>setError(e.message));},[load,user?.role]);
 const refreshInsights=useCallback(async()=>{
  if(!workspaceId)return;
  setInsightsBusy(true);setInsightsError("");
  try{
   const today=new Date().toISOString().slice(0,10);
   const [i,e,st,l,po]=await Promise.all([
    supabase.from("invoices").select("number,issue_date,due_date,currency,total,status,is_draft").eq("workspace_id",workspaceId).eq("is_draft",false).limit(1000),
    supabase.from("expenses").select("date,amount,currency_code,status").eq("workspace_id",workspaceId).gte("date",startDate(150)).limit(1500),
    supabase.from("stock").select("name,sku,quantity,low_stock,unit").eq("workspace_id",workspaceId).limit(1500),
    supabase.from("leads").select("name,company,next_follow_up_at").eq("workspace_id",workspaceId).not("next_follow_up_at","is",null).lt("next_follow_up_at",today+"T00:00:00Z").limit(500),
    supabase.from("purchase_orders").select("id,supplier_name,supplier_reference,status,expected_date").eq("workspace_id",workspaceId).not("expected_date","is",null).lt("expected_date",today).limit(500)
   ]);
   for(const result of [i,e,st,l,po])if(result.error)throw result.error;
   const datasets=[i.data||[],e.data||[],st.data||[],l.data||[],po.data||[]];
   const limits=[1000,1500,1500,500,500];
   const truncated=datasets.some((rows,index)=>rows.length>=limits[index]);
   setInsightsCoverageWarning(truncated?"Some source reached its safety row limit. Signals are based on a partial data set; review the source list before relying on a clear result.":"");
   setInsights(buildWorkspaceOperationalInsights({asOf:today,invoices:datasets[0],expenses:datasets[1],stock:datasets[2],leads:datasets[3],purchaseOrders:datasets[4]}));
   setInsightsUpdatedAt(new Date().toISOString());
  }catch(caught){setInsightsError(caught.message||"Business signals could not be refreshed.");}
  finally{setInsightsBusy(false);}
 },[workspaceId]);
 useEffect(()=>{
  if(!["admin","manager","accountant"].includes(user?.role))return;
  refreshInsights();
  const timer=setInterval(refreshInsights,5*60*1000);
  const onFocus=()=>refreshInsights();
  window.addEventListener("focus",onFocus);
  return()=>{clearInterval(timer);window.removeEventListener("focus",onFocus);};
 },[refreshInsights,user?.role]);
 const toggleMetric=m=>setMetrics(v=>v.includes(m)?v.filter(x=>x!==m):[...v,m]);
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
 if(!["admin","manager","accountant"].includes(user?.role))return null;
 return <section className="rounded-2xl border bg-white p-4 sm:p-5">
  <div className="flex items-center gap-2"><BarChart3 className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Business intelligence & cash-flow analytics</h2></div>
  <p className="mt-1 text-xs text-slate-500">Build saved reports from Workspace invoices, expenses, leads and stock. Amounts stay grouped by currency; no FX totals are mixed.</p>
  <div className="mt-4 rounded-xl border border-violet-100 bg-violet-50/50 p-3 sm:p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle className="h-4 w-4 text-violet-700"/>Proactive business signals</h3><p className="mt-1 text-xs text-slate-600">Automatically reviews stock, receivables, supplier dates, CRM follow-ups, expense run-rate and monthly sales trends. Refreshes every 5 minutes while this panel is open.</p></div><button className={outline} disabled={insightsBusy} onClick={refreshInsights}><RefreshCw className={"mr-1 inline h-3.5 w-3.5 "+(insightsBusy?"animate-spin":"")}/>Refresh signals</button></div>
   {insightsCoverageWarning&&<p role="status" className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{insightsCoverageWarning}</p>}
   {insightsError?<p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">{insightsError} No conclusion is drawn from data that failed to load.</p>:insights.length?<div className="mt-3 space-y-2">{insights.map(item=><article key={item.id} className="rounded-lg border border-white bg-white p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className={"rounded-full px-2 py-0.5 text-[10px] font-semibold "+(item.severity==="high"?"bg-red-100 text-red-700":"bg-amber-100 text-amber-800")}>{item.severity==="high"?"High priority":"Review"}</span><h4 className="text-xs font-semibold text-slate-900">{item.title}</h4></div><span className="text-[10px] text-slate-500">{item.count} signal{item.count===1?"":"s"}</span></div><p className="mt-1 text-xs text-slate-600">{item.summary}</p><p className="mt-2 text-xs text-slate-700"><strong>Suggested next step:</strong> {item.recommendation}</p></article>)}</div>:<p className="mt-3 flex items-center gap-2 rounded-lg bg-white p-3 text-xs text-emerald-700"><CheckCircle2 className="h-4 w-4"/>No signals found in the loaded records. Review the data-coverage note above if a source reached its row limit.</p>}
   <p className="mt-2 text-[10px] text-slate-500">{insightsUpdatedAt?"Last checked "+new Date(insightsUpdatedAt).toLocaleString():"Waiting for first data check."} · Suggestions only; financial or inventory changes are never made automatically.</p>
  </div>
  <div className="mt-4 grid gap-2 sm:grid-cols-3"><input className={input} placeholder="Report name" value={reportName} onChange={e=>setReportName(e.target.value)}/><select className={input} value={groupBy} onChange={e=>setGroupBy(e.target.value)}><option value="month">Group by month</option><option value="category">Group by expense category</option><option value="stage">Group by lead stage</option></select><select className={input} value={days} onChange={e=>setDays(e.target.value)}><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="180">Last 6 months</option><option value="365">Last 12 months</option></select></div>
  <div className="mt-3 flex flex-wrap gap-3">{METRICS.map(([m,label])=><label key={m} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={metrics.includes(m)} onChange={()=>toggleMetric(m)}/>{label}</label>)}</div>
  <div className="mt-3 flex flex-wrap gap-2"><button className={button} disabled={busy||!metrics.length} onClick={()=>run(()=>runReport(),"Custom report generated.")}>Run report</button><button className={outline} disabled={busy||!reportName.trim()||!metrics.length} onClick={save}><Save className="mr-1 inline h-3.5 w-3.5"/>Save report</button><button className={outline} disabled={busy} onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
  <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[540px] text-left text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2">Group</th><th>Currency</th>{metrics.map(m=><th key={m} className="text-right">{m.replaceAll("_"," ")}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-b"><td className="py-2">{r.group}</td><td>{r.currency}</td>{metrics.map(m=><td key={m} className="text-right tabular-nums">{Number(r[m]||0).toLocaleString(undefined,{maximumFractionDigits:2})}</td>)}</tr>)}{!rows.length&&<tr><td colSpan={metrics.length+2} className="py-4 text-center text-slate-500">Run a report to see results.</td></tr>}</tbody></table></div>
  <div className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">Saved reports</h3><div className="mt-2 space-y-2">{reports.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-xs"><button className="text-left font-semibold text-violet-700" onClick={()=>{setMetrics(r.metrics);setGroupBy(r.group_by);setDays(String(r.date_window_days));run(()=>runReport({metrics:r.metrics,groupBy:r.group_by,days:r.date_window_days}),"Saved report loaded.");}}>{r.report_name} · {r.group_by} · {r.date_window_days} days</button><button className={outline} disabled={busy} onClick={()=>deleteReport(r.id)}><Trash2 className="h-3.5 w-3.5"/></button></div>)}{!reports.length&&<p className="text-xs text-slate-500">No saved reports yet.</p>}</div></div>
  <div className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">3-month cash-flow forecast</h3><p className="mt-1 text-xs text-slate-500">Rule-based estimate: open invoice totals by due month minus average monthly expenses from the trailing three months. Currencies are kept separate; partial receipts are not netted.</p><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[540px] text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2">Month</th><th>Currency</th><th className="text-right">Receivables</th><th className="text-right">Expenses</th><th className="text-right">Net estimate</th></tr></thead><tbody>{forecast.map((r,i)=><tr key={i} className="border-b"><td className="py-2">{String(r.month).slice(0,7)}</td><td>{r.currency}</td><td className="text-right">{Number(r.expected_receivables).toLocaleString()}</td><td className="text-right">{Number(r.projected_expenses).toLocaleString()}</td><td className="text-right">{Number(r.projected_net).toLocaleString()}</td></tr>)}</tbody></table></div></div>
  <div className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">Six-month sales analytics</h3><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[500px] text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2">Month</th><th>Currency</th><th className="text-right">Invoices</th><th className="text-right">Sales</th><th className="text-right">Paid</th><th className="text-right">Open</th></tr></thead><tbody>{sales.map((r,i)=><tr key={i} className="border-b"><td className="py-2">{String(r.month).slice(0,7)}</td><td>{r.currency}</td><td className="text-right">{r.invoice_count}</td><td className="text-right">{Number(r.sales_total).toLocaleString()}</td><td className="text-right">{r.paid_count}</td><td className="text-right">{r.open_count}</td></tr>)}</tbody></table></div></div>
  {(error||notice)&&<p role={error?"alert":"status"} className={"mt-3 rounded-lg p-2 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section>;
}
