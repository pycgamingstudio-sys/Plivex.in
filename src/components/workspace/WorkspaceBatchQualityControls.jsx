import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { ShieldCheck,RefreshCw,AlertTriangle } from "lucide-react";

const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const action="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const labels={released:"Released",quarantined:"Quarantined",recalled:"Recalled",quality_rejected:"Quality rejected"};

export default function WorkspaceBatchQualityControls({user}){
 const workspaceId=user?.workspace_id;
 const [batches,setBatches]=useState([]);
 const [reasons,setReasons]=useState({});
 const [busyId,setBusyId]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const canManage=["admin","manager"].includes(user?.role);
 const canQuarantine=["admin","manager","storekeeper"].includes(user?.role);
 const load=useCallback(async()=>{
  if(!workspaceId)return;
  const {data,error}=await supabase.rpc("main_workspace_list_batch_quality",{p_workspace_id:workspaceId});
  if(error)throw error;
  if(data?.ok!==true)throw new Error(data?.reason||"Batch quality register unavailable.");
  setBatches(data.batches||[]);
 },[workspaceId]);
 useEffect(()=>{load().catch(e=>setError(e.message||"Could not load batch quality."));},[load]);
 const update=async(batch,status)=>{
  const reason=(reasons[batch.batch_id]||"").trim();
  if(reason.length<3){setError("Add a reason (at least 3 characters) before changing batch quality.");return;}
  setBusyId(batch.batch_id);setError("");setNotice("");
  try{
   const {data,error}=await supabase.rpc("main_workspace_set_batch_quality",{
    p_workspace_id:workspaceId,p_batch_id:batch.batch_id,p_quality_status:status,p_reason:reason
   });
   if(error)throw error;
   if(data?.ok!==true)throw new Error(data?.reason==="expired_batch_cannot_be_released"?"Expired batches cannot be released.":data?.reason==="manager_approval_required"?"A manager or admin must approve this quality status.":data?.reason||"Quality update rejected.");
   setNotice(batch.batch_number+" updated: "+labels[status]+".");
   setReasons(v=>({...v,[batch.batch_id]:""}));
   await load();
  }catch(e){setError(e.message||"Batch quality update failed.");}
  finally{setBusyId("");}
 };
 const statusStyle={released:"bg-emerald-50 text-emerald-700",quarantined:"bg-amber-50 text-amber-800",recalled:"bg-rose-50 text-rose-700",quality_rejected:"bg-slate-100 text-slate-700"};
 if(!["admin","manager","storekeeper"].includes(user?.role))return null;
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-blue-700"/><div><h3 className="text-base font-bold text-slate-900">Batch traceability & quality control</h3><p className="text-xs text-slate-500">Review received lots, expiry and quality holds. Every status change is recorded in an immutable audit trail.</p></div></div>
   <button type="button" className={action} onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button>
  </div>
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
  {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}
  <div className="space-y-3">
   {batches.map(batch=>{
    const expired=batch.expires_on&&batch.expires_on<new Date().toISOString().slice(0,10);
    const status=expired&&batch.quality_status==="released"?"expired":batch.quality_status;
    const style=statusStyle[batch.quality_status]||"bg-rose-50 text-rose-700";
    return <article key={batch.batch_id} className="rounded-xl border border-slate-200 p-3">
     <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="text-sm font-semibold text-slate-900">{batch.batch_number} · {batch.stock_name}</p><p className="text-xs text-slate-500">{batch.warehouse_name} · Qty {batch.quantity} · Expires {batch.expires_on||"Not set"}</p></div>
      <span className={"rounded-full px-2 py-1 text-[10px] font-bold "+(status==="expired"?"bg-rose-50 text-rose-700":style)}>{labels[batch.quality_status]||"Released"}{status==="expired"?" · Expired":""}</span>
     </div>
     {batch.quality_note&&<p className="mt-2 text-xs text-slate-600">Latest note: {batch.quality_note}</p>}
     <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
      <input className={field} maxLength={500} value={reasons[batch.batch_id]||""} onChange={e=>setReasons(v=>({...v,[batch.batch_id]:e.target.value}))} placeholder="Reason for quality decision (required)"/>
      <div className="flex flex-wrap gap-1">
       {canQuarantine&&batch.quality_status!=="quarantined"&&<button type="button" className={action} disabled={busyId===batch.batch_id} onClick={()=>update(batch,"quarantined")}>Quarantine</button>}
       {canManage&&batch.quality_status!=="recalled"&&<button type="button" className={action} disabled={busyId===batch.batch_id} onClick={()=>update(batch,"recalled")}>Recall</button>}
       {canManage&&batch.quality_status!=="quality_rejected"&&<button type="button" className={action} disabled={busyId===batch.batch_id} onClick={()=>update(batch,"quality_rejected")}>Reject</button>}
       {canManage&&batch.quality_status!=="released"&&!expired&&<button type="button" className={action} disabled={busyId===batch.batch_id} onClick={()=>update(batch,"released")}>Release</button>}
      </div>
     </div>
     {!!batch.events?.length&&<details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-slate-600">Quality history ({batch.events.length})</summary><ol className="mt-2 space-y-2 border-l border-slate-200 pl-3">{batch.events.map((event,index)=><li key={index} className="text-xs"><p className="font-semibold">{event.from_status?labels[event.from_status]:"New"} → {labels[event.to_status]}</p><p className="text-slate-500">{event.reason} · {new Date(event.created_at).toLocaleString()}</p></li>)}</ol></details>}
    </article>;
   })}
   {!batches.length&&<div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500"><AlertTriangle className="mx-auto mb-2 h-5 w-5"/>No received batches are available for quality review.</div>}
  </div>
 </section>;
}
