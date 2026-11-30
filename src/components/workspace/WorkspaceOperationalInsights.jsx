import { useCallback,useEffect,useState } from "react";
import { AlertTriangle,CheckCircle2,RefreshCw } from "lucide-react";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { buildWorkspaceOperationalInsights } from "@/global/analytics/operational-insights.js";

const startDate=days=>{const d=new Date();d.setDate(d.getDate()-days);return d.toISOString().slice(0,10);};
const roles=["admin","manager","accountant","storekeeper"];

export default function WorkspaceOperationalInsights(){
 const {user}=useAuth();
 const workspaceId=user?.workspace_id;
 const [insights,setInsights]=useState([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [coverageWarning,setCoverageWarning]=useState("");
 const [updatedAt,setUpdatedAt]=useState("");
 const [savedAlerts,setSavedAlerts]=useState([]);
 const [feedError,setFeedError]=useState("");
 const [acknowledging,setAcknowledging]=useState("");
 const acknowledge=useCallback(async(id)=>{
  if(!workspaceId||!id)return;
  setAcknowledging(id);
  try{
   const {data,error}=await supabase.rpc("main_workspace_acknowledge_business_insight",{p_workspace_id:workspaceId,p_insight_id:id});
   if(error)throw error;
   if(!data?.ok)throw new Error(data?.reason||"Alert could not be acknowledged.");
   setSavedAlerts(current=>current.map(item=>item.id===id?{...item,status:"acknowledged",acknowledged_at:new Date().toISOString()}:item));
  }catch(caught){setFeedError(caught.message||"Alert acknowledgement failed.");}
  finally{setAcknowledging("");}
 },[workspaceId]);
 const refresh=useCallback(async()=>{
  if(!workspaceId)return;
  setBusy(true);setError("");setCoverageWarning("");
  try{
   const today=new Date().toISOString().slice(0,10);
   const canFinancial=["admin","manager","accountant"].includes(user?.role);
   const canInventory=["admin","manager","storekeeper"].includes(user?.role);
   const canCrm=["admin","manager","employee"].includes(user?.role);
   const empty={data:[],error:null};
   const [i,e,st,l,po,ta,ib]=await Promise.all([
    canFinancial?supabase.from("invoices").select("number,issue_date,due_date,currency,total,status,is_draft").eq("workspace_id",workspaceId).eq("is_draft",false).limit(1000):Promise.resolve(empty),
    canFinancial?supabase.from("expenses").select("date,amount,currency_code,status").eq("workspace_id",workspaceId).gte("date",startDate(150)).limit(1500):Promise.resolve(empty),
    canInventory?supabase.from("stock").select("name,sku,quantity,low_stock,unit").eq("workspace_id",workspaceId).limit(1500):Promise.resolve(empty),
    canCrm?supabase.from("leads").select("name,company,next_follow_up_at").eq("workspace_id",workspaceId).not("next_follow_up_at","is",null).lt("next_follow_up_at",today+"T00:00:00Z").limit(500):Promise.resolve(empty),
    ["admin","manager","accountant","storekeeper"].includes(user?.role)?supabase.from("purchase_orders").select("id,supplier_name,supplier_reference,status,expected_date").eq("workspace_id",workspaceId).not("expected_date","is",null).lt("expected_date",today).limit(500):Promise.resolve(empty),
    canCrm?supabase.from("lead_activities").select("id,activity_type,body,due_at,completed_at").eq("workspace_id",workspaceId).is("completed_at",null).not("due_at","is",null).lt("due_at",today+"T00:00:00Z").limit(500):Promise.resolve(empty),
    canInventory?supabase.from("inventory_batches").select("id,batch_number,quantity,expires_on").eq("workspace_id",workspaceId).gt("quantity",0).not("expires_on","is",null).lte("expires_on",new Date(Date.parse(today+"T00:00:00Z")+30*86400000).toISOString().slice(0,10)).limit(1000):Promise.resolve(empty)
   ]);
   for(const result of [i,e,st,l,po,ta,ib])if(result.error)throw result.error;
   const datasets=[i.data||[],e.data||[],st.data||[],l.data||[],po.data||[],ta.data||[],ib.data||[]];
   const limits=[1000,1500,1500,500,500,500,1000];
   const restricted=(!canFinancial)||(!canInventory)||(!canCrm);
   const truncated=datasets.some((rows,index)=>rows.length>=limits[index]);
   const warnings=[];
   if(restricted)warnings.push("Some modules are hidden by your role. Signals cover only the records your role is allowed to read.");
   if(truncated)warnings.push("A source reached its safety row limit; results may be incomplete.");
   if(warnings.length)setCoverageWarning(warnings.join(" "));
   setInsights(buildWorkspaceOperationalInsights({asOf:today,invoices:datasets[0],expenses:datasets[1],stock:datasets[2],leads:datasets[3],purchaseOrders:datasets[4],leadActivities:datasets[5],inventoryBatches:datasets[6]}));
   const {data:feedData,error:feedLoadError}=await supabase.rpc("main_workspace_list_business_insights",{p_workspace_id:workspaceId,p_limit:30});
   if(feedLoadError)throw feedLoadError;
   if(!feedData?.ok)throw new Error(feedData?.reason||"Saved business alerts are unavailable.");
   setSavedAlerts(Array.isArray(feedData.insights)?feedData.insights:[]);setFeedError("");
   setUpdatedAt(new Date().toISOString());
  }catch(caught){setError(caught.message||"Business signals could not be refreshed.");setFeedError(caught.message||"Saved business alerts could not be loaded.");}
  finally{setBusy(false);}
 },[workspaceId,user?.role]);
 useEffect(()=>{
  if(!roles.includes(user?.role))return;
  refresh();
  const timer=setInterval(refresh,5*60*1000);
  const onFocus=()=>refresh();
  window.addEventListener("focus",onFocus);
  return()=>{clearInterval(timer);window.removeEventListener("focus",onFocus);};
 },[refresh,user?.role]);
 if(!roles.includes(user?.role))return null;
 return <section className="rounded-2xl border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-label="Proactive business insights">
  <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2.5"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><AlertTriangle className="h-4 w-4"/></span><div><h2 className="text-sm font-bold text-slate-900">Plivex Business Signals</h2><p className="text-[11px] text-slate-500">Stock, receivables, supplier deliveries, CRM follow-ups, expenses and sales.</p></div></div><button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50" disabled={busy} onClick={refresh}><RefreshCw className={"mr-1 inline h-3.5 w-3.5 "+(busy?"animate-spin":"")}/>Refresh</button></div>
  <p className="mt-2 text-[11px] text-slate-500">Checks automatically when the dashboard opens, on return to the app and every five minutes while open.</p>
  {coverageWarning&&<p role="status" className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{coverageWarning}</p>}
  {error?<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error} No conclusion is drawn from data that failed to load.</p>:insights.length?<div className="mt-3 space-y-2">{insights.map(item=><article key={item.id} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className={"rounded-full px-2 py-0.5 text-[10px] font-semibold "+(item.severity==="high"?"bg-red-100 text-red-700":"bg-amber-100 text-amber-800")}>{item.severity==="high"?"High priority":"Review"}</span><h3 className="text-xs font-semibold text-slate-900">{item.title}</h3></div><span className="text-[10px] text-slate-500">{item.count} signal{item.count===1?"":"s"}</span></div><p className="mt-1 text-xs text-slate-600">{item.summary}</p><p className="mt-2 text-xs text-slate-700"><strong>Suggested next step:</strong> {item.recommendation}</p><button type="button" className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800" onClick={()=>window.dispatchEvent(new CustomEvent("plivex-nova-prefill",{detail:{prompt:"Review this Main Workspace business signal using live records. Prepare the safest appropriate next action, show the exact records and changes, and wait for my explicit confirmation before executing anything. If the action is unsupported or data is incomplete, explain that clearly. Signal: "+item.title+". Details: "+item.summary+". Recommendation: "+item.recommendation}}))}>Ask Nova to prepare this action</button></article>)}</div>:<p className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 className="h-4 w-4"/>No signals found in the loaded records{coverageWarning?" (coverage is partial).":"."}</p>}
  <div className="mt-4 border-t border-slate-100 pt-3">
   <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-slate-900">Saved business alerts</h3><span className="text-[10px] text-slate-500">{savedAlerts.length} active</span></div>
   {feedError&&<p role="alert" className="mt-2 text-xs text-red-700">{feedError}</p>}
   {savedAlerts.length?<div className="mt-2 space-y-2">{savedAlerts.map(item=><article key={item.id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className={"rounded-full px-2 py-0.5 text-[10px] font-semibold "+(item.severity==="high"?"bg-red-100 text-red-700":"bg-amber-100 text-amber-800")}>{item.severity}</span><strong className="text-xs text-slate-900">{item.title}</strong></div><span className="text-[10px] text-slate-500">{item.status==="acknowledged"?"Acknowledged":"Open"}</span></div><p className="mt-1 text-xs text-slate-600">{item.summary}</p><p className="mt-1 text-[10px] text-slate-500">First seen {new Date(item.first_seen_at).toLocaleString()} · Last seen {new Date(item.last_seen_at).toLocaleString()}</p>{item.status==="open"&&<button type="button" disabled={acknowledging===item.id} onClick={()=>acknowledge(item.id)} className="mt-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">{acknowledging===item.id?"Saving…":"Acknowledge"}</button>}</article>)}</div>:<p className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">No saved alerts yet. The scheduled sweep checks every six hours; live checks still run when this dashboard opens.</p>}
  </div>
  <p className="mt-3 text-[10px] text-slate-500">{updatedAt?"Last checked "+new Date(updatedAt).toLocaleString():"Waiting for first data check."} · Suggestions only; financial and inventory changes are never made automatically.</p>
 </section>;
}
