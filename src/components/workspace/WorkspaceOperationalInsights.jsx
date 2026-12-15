import { useCallback,useEffect,useState } from "react";
import { AlertTriangle,CheckCircle2,RefreshCw } from "lucide-react";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";

const roles=["admin","manager","accountant","storekeeper"];

export default function WorkspaceOperationalInsights({ home = false } = {}){
 const {user}=useAuth();
 const workspaceId=user?.workspace_id;
 const [savedAlerts,setSavedAlerts]=useState([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [coverageWarning,setCoverageWarning]=useState("");
 const [updatedAt,setUpdatedAt]=useState("");
 const [acknowledging,setAcknowledging]=useState("");

 const loadFeed=useCallback(async()=>{
  const {data,error}=await supabase.rpc("main_workspace_list_business_insights",{p_workspace_id:workspaceId,p_limit:30});
  if(error)throw error;
  if(!data?.ok)throw new Error(data?.reason||"Saved business alerts are unavailable.");
  setSavedAlerts(Array.isArray(data.insights)?data.insights:[]);
  setUpdatedAt(new Date().toISOString());
 },[workspaceId]);

 const refresh=useCallback(async()=>{
  if(!workspaceId)return;
  setBusy(true);setError("");setCoverageWarning("");
  try{
   const {data,error}=await supabase.functions.invoke("sweep-workspace-business-insights",{body:{workspace_id:workspaceId}});
   if(error)throw error;
   if(!data?.ok)throw new Error(data?.error||"Business signals could not be refreshed.");
   if(data.coverage_limited)setCoverageWarning("Some modules or records are outside your role or reached a safety limit. Existing alerts are preserved until a complete scan can verify them.");
   await loadFeed();
  }catch(caught){setError(caught.message||"Business signals could not be refreshed.");}
  finally{setBusy(false);}
 },[workspaceId,loadFeed]);

 const acknowledge=useCallback(async(id)=>{
  if(!workspaceId||!id)return;
  setAcknowledging(id);
  try{
   const {data,error}=await supabase.rpc("main_workspace_acknowledge_business_insight",{p_workspace_id:workspaceId,p_insight_id:id});
   if(error)throw error;
   if(!data?.ok)throw new Error(data?.reason||"Alert could not be acknowledged.");
   await loadFeed();
  }catch(caught){setError(caught.message||"Alert acknowledgement failed.");}
  finally{setAcknowledging("");}
 },[workspaceId,loadFeed]);

 useEffect(()=>{
  if(!roles.includes(user?.role))return;
  if(home){loadFeed().catch(()=>setError("Could not load saved alerts."));return;}
  refresh();
  const onFocus=()=>refresh();
  window.addEventListener("focus",onFocus);
  return()=>window.removeEventListener("focus",onFocus);
 },[refresh,loadFeed,user?.role,home]);

 if(!roles.includes(user?.role))return null;
 if(home) return error || !updatedAt ? null : <section className="ui-panel" data-module-group="nova"><h2 className="font-bold">Business Signals</h2><a href="/workspace/signals" className="block py-2 text-primary">{savedAlerts.filter(item=>item.status==="open").length} open alerts</a></section>;
 return <section className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm sm:p-5" aria-label="Proactive business insights">
  <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2.5"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><AlertTriangle className="h-4 w-4"/></span><div><h2 className="text-sm font-bold text-slate-900">Plivex Business Signals</h2><p className="text-[11px] text-slate-500">Stock, expiry, receivables, supplier deliveries, CRM tasks, expenses and sales.</p></div></div><button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50" disabled={busy} onClick={refresh}><RefreshCw className={"mr-1 inline h-3.5 w-3.5 "+(busy?"animate-spin":"")}/>Refresh</button></div>
  <p className="mt-2 text-[11px] text-slate-500">A secure server-side scan runs when you refresh or open the dashboard. A scheduled sweep also runs every six hours.</p>
  {coverageWarning&&<p role="status" className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{coverageWarning}</p>}
  {error&&<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error} <button type="button" onClick={refresh} disabled={busy}>Retry</button></p>}
  <div className="mt-4 border-t border-slate-100 pt-3">
   <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-slate-900">Saved business alerts</h3><span className="text-[10px] text-slate-500">{savedAlerts.length} active</span></div>
   {savedAlerts.length?<div className="mt-2 space-y-2">{savedAlerts.map(item=><article key={item.id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className={"rounded-full px-2 py-0.5 text-[10px] font-semibold "+(item.severity==="high"?"bg-red-100 text-red-700":"bg-amber-100 text-amber-800")}>{item.severity}</span><strong className="text-xs text-slate-900">{item.title}</strong></div><span className="text-[10px] text-slate-500">{item.status==="acknowledged"?"Acknowledged":"Open"}</span></div><p className="mt-1 text-xs text-slate-600">{item.summary}</p><p className="mt-1 text-xs text-slate-700"><strong>Suggested next step:</strong> {item.recommendation}</p><p className="mt-1 text-[10px] text-slate-500">First seen {new Date(item.first_seen_at).toLocaleString()} · Last seen {new Date(item.last_seen_at).toLocaleString()}</p><div className="mt-2 flex flex-wrap gap-2">{item.status==="open"&&<button type="button" disabled={acknowledging===item.id} onClick={()=>acknowledge(item.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">{acknowledging===item.id?"Saving…":"Acknowledge"}</button>}<button type="button" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800" onClick={()=>window.dispatchEvent(new CustomEvent("plivex-nova-prefill",{detail:{prompt:"Review this saved Main Workspace business signal using live records. Prepare the safest appropriate next action, show the exact records and changes, and wait for my explicit confirmation before executing anything. If the action is unsupported or data is incomplete, explain that clearly. Signal: "+item.title+". Details: "+item.summary+". Recommendation: "+item.recommendation}}))}>Ask Nova to prepare</button></div></article>)}</div>:<p className="mt-2 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 className="h-4 w-4"/>{busy?"Checking workspace records…":"No active alerts in the latest saved scan."}</p>}
  </div>
  <p className="mt-3 text-[10px] text-slate-500">{updatedAt?"Last checked "+new Date(updatedAt).toLocaleString():"Waiting for first check."} · Suggestions only; financial and inventory changes are never made automatically.</p>
 </section>;
}
