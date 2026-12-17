import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { ClipboardCheck,RefreshCw,Plus,CheckCircle2 } from "lucide-react";

const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary="rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

export default function WorkspaceInventoryCounts({user,warehouses=[],stock=[]}){
 const workspaceId=user?.workspace_id;
 const [counts,setCounts]=useState([]);
 const [selectedId,setSelectedId]=useState("");
 const [lineValues,setLineValues]=useState({});
 const [warehouseId,setWarehouseId]=useState("");
 const [countNumber,setCountNumber]=useState("COUNT-"+new Date().toISOString().slice(0,10).replaceAll("-","")+"-"+String(Date.now()).slice(-4));
 const [approvalReason,setApprovalReason]=useState("");
 const hasCountableStock=stock.some(item=>item.warehouse_id===warehouseId);
 const [creating,setCreating]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const canCount=["admin","manager","storekeeper"].includes(user?.role);
 const canApprove=["admin","manager"].includes(user?.role);

 const load=useCallback(async()=>{
  if(!workspaceId)return;
  const {data,error}=await supabase.rpc("main_workspace_list_stock_counts",{p_workspace_id:workspaceId});
  if(error)throw error;
  if(data?.ok!==true)throw new Error(data?.reason||"Stock counts could not be loaded.");
  setCounts(data.counts||[]);
 },[workspaceId]);

 useEffect(()=>{load().catch(e=>setError(e.message||"Could not load stock counts."));},[load]);
 const selected=counts.find(item=>item.id===selectedId)||counts[0]||null;
 const lines=selected?.lines||[];
 const complete=lines.length>0&&lines.every(line=>line.counted_quantity!==null&&line.counted_quantity!==undefined);
 
 useEffect(()=>{
  if(!selected)return;
  setSelectedId(selected.id);
  setLineValues(Object.fromEntries((selected.lines||[]).map(line=>[line.stock_id,line.counted_quantity==null?"":String(line.counted_quantity)])));
 },[selected?.id,selected?.status,selected?.lines]);

 const call=async(name,args)=>{
  const {data,error}=await supabase.rpc(name,args);
  if(error)throw error;
  if(data?.ok!==true){const reason=data?.reason;throw new Error(reason==="stock_changed_since_count_started"?"Stock changed after this count was opened. Create a fresh count and recount before approval.":reason||"Stock count operation failed.");}
  return data;
 };
 const run=async(fn,msg)=>{
  setBusy(true);setError("");setNotice("");
  try{await fn();await load();setNotice(msg);}
  catch(e){setError(e.message||"Operation failed.");}
  finally{setBusy(false);}
 };
 const create=async(e)=>{
  e.preventDefault();
  await run(async()=>{
   const result=await call("main_workspace_create_stock_count",{p_workspace_id:workspaceId,p_warehouse_id:warehouseId,p_count_number:countNumber.trim()});
   setSelectedId(result.count_id);setCreating(false);setCountNumber("COUNT-"+new Date().toISOString().slice(0,10).replaceAll("-","")+"-"+String(Date.now()).slice(-4));
  },"Stock count created. Enter the physical quantities for every line.");
 };
 const saveLine=(line)=>{
  const raw=lineValues[line.stock_id];
  if(raw===""||!Number.isFinite(Number(raw))||Number(raw)<0){setError("Enter a valid counted quantity (zero is allowed).");return;}
  return run(()=>call("main_workspace_set_stock_count_line",{
   p_workspace_id:workspaceId,p_count_id:selected.id,p_stock_id:line.stock_id,p_counted_quantity:Number(raw)
  }),"Counted quantity saved.");
 };
 const submit=()=>run(()=>call("main_workspace_submit_stock_count",{p_workspace_id:workspaceId,p_count_id:selected.id}),"Stock count submitted for approval.");
 const approve=()=>run(async()=>{
  if(approvalReason.trim().length<3)throw new Error("Add an approval reason before posting stock adjustments.");
  await call("main_workspace_approve_stock_count",{p_workspace_id:workspaceId,p_count_id:selected.id,p_reason:approvalReason.trim()});
  setApprovalReason("");
 },"Stock count approved. Inventory adjustments are recorded in the stock movement ledger.");

 if(!canCount)return null;
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-blue-700"/><div><h3 className="text-base font-bold text-slate-900">Stock counts & reconciliation</h3><p className="text-xs text-slate-500">Capture physical counts, review variances and post approved adjustments.</p></div></div>
   <div className="flex gap-2"><button type="button" className={outline} disabled={busy} onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button><button type="button" className={primary} onClick={()=>setCreating(v=>!v)}><Plus className="mr-1 inline h-3.5 w-3.5"/>New count</button></div>
  </div>
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
  {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}
  {creating&&<form onSubmit={create} className="grid gap-2 rounded-xl border border-blue-100 bg-blue-50/40 p-3 sm:grid-cols-[1fr_1fr_auto]">
   <label className="text-xs font-semibold text-slate-600">Warehouse<select required className={field+" mt-1"} value={warehouseId} onChange={e=>setWarehouseId(e.target.value)}><option value="">Select active warehouse</option>{warehouses.filter(w=>w.is_active&&stock.some(item=>item.warehouse_id===w.id)).map(w=><option key={w.id} value={w.id}>{w.name} · {w.code}</option>)}</select></label>
   <label className="text-xs font-semibold text-slate-600">Count reference<input required maxLength={80} className={field+" mt-1"} value={countNumber} onChange={e=>setCountNumber(e.target.value)}/></label>
   <button className={primary+" self-end"} disabled={busy||!warehouseId||!hasCountableStock||!countNumber.trim()}>Create count</button>
  </form>}
  <div className="grid gap-3 lg:grid-cols-[minmax(220px,0.8fr)_minmax(0,2fr)]">
   <div className="space-y-2">
    <label className="block text-xs font-semibold text-slate-600">Count register<select className={field+" mt-1"} value={selected?.id||""} onChange={e=>setSelectedId(e.target.value)}><option value="">Select a stock count</option>{counts.map(c=><option key={c.id} value={c.id}>{c.count_number} · {c.status}</option>)}</select></label>
    {!counts.length&&<p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">No stock counts yet. Create a count for an active warehouse.</p>}
    {selected&&<div className="rounded-lg border border-slate-200 p-3 text-xs"><p className="font-semibold text-slate-900">{selected.count_number}</p><p className="mt-1 text-slate-500">{selected.warehouse_name} · {selected.status.replaceAll("_"," ")}</p><p className="mt-2 text-slate-500">{lines.length} stock lines</p>{selected.approved_at&&<p className="mt-1 text-emerald-700">Approved {new Date(selected.approved_at).toLocaleString()}</p>}</div>}
   </div>
   <div className="min-w-0 space-y-3">
    {selected&&<>
     <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-bold text-slate-900">Physical count lines</h4><p className="text-xs text-slate-500">System quantity is a snapshot from when the count was created.</p></div><span className="text-xs font-semibold text-slate-500">{complete?"All lines counted":"Count pending"}</span></div>
     <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[560px] text-xs"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left">Item</th><th className="px-3 py-2 text-right">System</th><th className="px-3 py-2 text-right">Physical count</th><th className="px-3 py-2 text-right">Variance</th><th className="px-3 py-2 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{lines.map(line=><tr key={line.stock_id}><td className="px-3 py-3 font-semibold">{line.stock_name}<span className="block text-[10px] font-normal text-slate-400">{line.sku||"No SKU"}</span></td><td className="px-3 py-3 text-right tabular-nums">{line.system_quantity} {line.unit||""}</td><td className="px-3 py-3 text-right"><input aria-label={"Physical count for "+line.stock_name} disabled={selected.status!=="draft"||busy} type="number" min="0" step="0.0001" className="w-28 rounded-md border border-slate-300 px-2 py-1.5 text-right" value={lineValues[line.stock_id]??""} onChange={e=>setLineValues(v=>({...v,[line.stock_id]:e.target.value}))}/></td><td className={"px-3 py-3 text-right font-semibold tabular-nums "+(Number(line.variance_quantity)>0?"text-emerald-700":Number(line.variance_quantity)<0?"text-rose-700":"text-slate-500")}>{line.counted_quantity==null?"—":Number(line.variance_quantity)>0?"+":""}{line.counted_quantity==null?"":line.variance_quantity}</td><td className="px-3 py-3 text-right">{selected.status==="draft"&&<button type="button" className={outline} disabled={busy||lineValues[line.stock_id]===undefined||lineValues[line.stock_id]===(line.counted_quantity==null?"":String(line.counted_quantity))} onClick={()=>saveLine(line)}>Save</button>}</td></tr>)}</tbody></table></div>
     {selected.status==="draft"&&<button type="button" className={primary} disabled={busy||!complete} onClick={submit}>Submit for approval</button>}
     {selected.status==="submitted"&&canApprove&&<div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/40 p-3"><label className="block text-xs font-semibold text-slate-600">Approval reason<input maxLength={500} className={field+" mt-1"} value={approvalReason} onChange={e=>setApprovalReason(e.target.value)} placeholder="Explain the reviewed stock variance"/></label><button type="button" className={primary} disabled={busy||approvalReason.trim().length<3} onClick={approve}><CheckCircle2 className="mr-1 inline h-3.5 w-3.5"/>Approve & post adjustments</button></div>}
     {selected.status==="approved"&&<p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">This count is final. Variance adjustments have been posted to the inventory ledger.</p>}
    </>}
   </div>
  </div>
 </section>;
}
