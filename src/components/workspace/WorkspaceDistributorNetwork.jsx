import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { Store,RefreshCw,Plus } from "lucide-react";
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const btn="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
export default function WorkspaceDistributorNetwork({workspaceId,role,clients=[],currency="INR"}){
 const [rows,setRows]=useState([]);const [rfqs,setRfqs]=useState([]);const [priceLists,setPriceLists]=useState([]);const [form,setForm]=useState({client_id:"",code:"",price_list_id:"",credit_limit:"0",notes:""});
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const canManage=["admin","manager"].includes(role);const canView=["admin","manager","accountant"].includes(role);
 const load=useCallback(async()=>{if(!workspaceId||!canView)return;const [d,r,p]=await Promise.all([
  supabase.rpc("main_workspace_list_distributors",{p_workspace_id:workspaceId}),
  supabase.rpc("main_workspace_list_distributor_rfqs",{p_workspace_id:workspaceId}),
  canManage?supabase.rpc("main_workspace_list_sales_price_lists",{p_workspace_id:workspaceId}):Promise.resolve({data:{ok:true,price_lists:[]},error:null})
 ]);if(d.error)throw d.error;if(r.error)throw r.error;if(p.error)throw p.error;if(!d.data?.ok||!r.data?.ok||!p.data?.ok)throw new Error(d.data?.reason||r.data?.reason||p.data?.reason||"Distributor records unavailable.");setRows(d.data.distributors||[]);setRfqs(r.data.rfqs||[]);setPriceLists(p.data.price_lists||[]);},[workspaceId,canView,canManage]);
 useEffect(()=>{load().catch(e=>setError(e.message));},[load]);
 const create=async e=>{e.preventDefault();setBusy(true);setError("");setNotice("");try{const {data,error:rpcError}=await supabase.rpc("main_workspace_upsert_distributor",{p_workspace_id:workspaceId,p_client_id:form.client_id,p_distributor_code:form.code,p_price_list_id:form.price_list_id||null,p_credit_limit:Number(form.credit_limit),p_currency_code:currency,p_notes:form.notes||null});if(rpcError)throw rpcError;if(!data?.ok)throw new Error(data?.reason||"Distributor could not be saved.");setNotice("Distributor account saved.");setForm({client_id:"",code:"",price_list_id:"",credit_limit:"0",notes:""});await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const update=async(rfq,status)=>{setBusy(true);setError("");try{const {data,error:rpcError}=await supabase.rpc("main_workspace_set_distributor_rfq_status",{p_workspace_id:workspaceId,p_rfq_id:rfq.id,p_status:status});if(rpcError)throw rpcError;if(!data?.ok)throw new Error(data?.reason||"RFQ status could not be changed.");setNotice("RFQ status updated.");await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 if(!canView)return null;
 return <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
  <div className="flex items-center gap-2"><Store className="h-5 w-5"/><h2 className="font-semibold">B2B distributor network</h2></div>
  <p className="text-xs text-slate-500">Manage distributor relationships, negotiated price-list links, credit-limit visibility and buyer RFQs. Credit limits are informational until connected to an approved credit-control workflow.</p>
  {canManage&&<form onSubmit={create} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2">
   <h3 className="text-sm font-semibold sm:col-span-2">Add or update distributor</h3>
   <select className={field} required value={form.client_id} onChange={e=>setForm(v=>({...v,client_id:e.target.value}))}><option value="">Choose customer</option>{clients.map(c=><option key={c.id} value={c.id}>{c.company||c.name}</option>)}</select>
   <input className={field} required minLength={2} maxLength={60} placeholder="Distributor code" value={form.code} onChange={e=>setForm(v=>({...v,code:e.target.value}))}/>
   <select className={field} value={form.price_list_id} onChange={e=>setForm(v=>({...v,price_list_id:e.target.value}))}><option value="">No negotiated price list</option>{priceLists.filter(p=>!p.client_id||p.client_id===form.client_id).map(p=><option key={p.id} value={p.id}>{p.name} · {p.currency_code}</option>)}</select> 
   <input className={field} type="number" min="0" step="0.01" placeholder="Credit limit" value={form.credit_limit} onChange={e=>setForm(v=>({...v,credit_limit:e.target.value}))}/>
   <input className={field} maxLength={1000} placeholder="Notes (optional)" value={form.notes} onChange={e=>setForm(v=>({...v,notes:e.target.value}))}/>
   <button className={btn} disabled={busy}><Plus className="mr-1 inline h-3.5 w-3.5"/>Save distributor</button>
  </form>}
  <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Distributors</h3><button type="button" className="rounded-lg border px-3 py-2 text-xs" disabled={busy} onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
  <div className="grid gap-2 sm:grid-cols-2">{rows.map(r=><article key={r.id} className="rounded-xl border p-3 text-xs"><p className="font-semibold">{r.client_name} · {r.distributor_code}</p><p className="mt-1 text-slate-500">Credit limit: {new Intl.NumberFormat(undefined,{style:"currency",currency:r.currency_code||currency}).format(Number(r.credit_limit||0))} · {r.rfq_count} RFQs · {r.status}</p></article>)}</div>
  <div><h3 className="mb-2 text-sm font-semibold">Distributor RFQ inbox</h3><div className="space-y-2">{rfqs.map(r=><article key={r.id} className="rounded-xl border p-3 text-xs"><div className="flex flex-wrap justify-between gap-2"><strong>{r.rfq_number} · {r.client_name}</strong><span>{r.status}</span></div>{r.buyer_note&&<p className="mt-1 text-slate-600">{r.buyer_note}</p>}<ul className="mt-2 list-disc pl-5">{(r.lines||[]).map((line,i)=><li key={line.stock_id+i}>{line.product_name} × {line.quantity}</li>)}</ul>{canManage&&["submitted","under_review","quoted"].includes(r.status)&&<div className="mt-2 flex flex-wrap gap-2">{["under_review","quoted","accepted","declined"].map(status=><button key={status} disabled={busy} onClick={()=>update(r,status)} className="rounded-lg border px-2 py-1 capitalize">{status.replace("_"," ")}</button>)}</div>}</article>)}{!rfqs.length&&<p className="text-xs text-slate-500">No distributor RFQs received.</p>}</div></div>
  {(error||notice)&&<p role={error?"alert":"status"} className={"rounded-lg p-3 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section>;
}
