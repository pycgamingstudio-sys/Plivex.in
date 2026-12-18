import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { ShoppingCart,RefreshCw,Send } from "lucide-react";
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
export default function CustomerDistributorRFQ({portalWorkspace}){
 const [catalog,setCatalog]=useState([]);const [rfqs,setRfqs]=useState([]);const [qty,setQty]=useState({});const [note,setNote]=useState("");
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const load=useCallback(async()=>{const [c,r]=await Promise.all([
  supabase.rpc("global_customer_portal_list_distributor_catalog",{p_workspace_id:portalWorkspace}),
  supabase.rpc("main_workspace_list_distributor_rfqs",{p_workspace_id:portalWorkspace})
 ]);if(c.error)throw c.error;if(r.error)throw r.error;if(!c.data?.ok)throw new Error(c.data?.reason||"Distributor catalogue unavailable.");if(!r.data?.ok)throw new Error(r.data?.reason||"RFQ history unavailable.");setCatalog(c.data.items||[]);setRfqs(r.data.rfqs||[]);},[portalWorkspace]);
 useEffect(()=>{load().catch(e=>setError(e.message));},[load]);
 const submit=async()=>{const lines=catalog.filter(x=>Number(qty[x.stock_id]||0)>0).map(x=>({stock_id:x.stock_id,quantity:Number(qty[x.stock_id]),description:x.name}));if(!lines.length){setError("Choose a positive quantity for at least one product.");return;}setBusy(true);setError("");setNotice("");try{const {data,error:rpcError}=await supabase.rpc("main_workspace_create_distributor_rfq",{p_workspace_id:portalWorkspace,p_lines:lines,p_buyer_note:note||null});if(rpcError)throw rpcError;if(!data?.ok)throw new Error(data?.reason||"RFQ could not be submitted.");setNotice("RFQ "+data.rfq_number+" submitted.");setQty({});setNote("");await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center gap-2"><ShoppingCart className="h-5 w-5"/><h3 className="font-semibold">Wholesale catalogue & RFQ</h3></div><p className="text-xs text-slate-500">Request a distributor quote. Your workspace only sees products and requests linked to your verified customer access.</p>
  <div className="space-y-2">{catalog.map(item=><div key={item.stock_id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_120px] sm:items-center"><div><p className="text-sm font-semibold">{item.name}</p><p className="text-xs text-slate-500">{item.sku||"—"} · {item.unit||"unit"}</p></div><input aria-label={"Quantity for "+item.name} className={field} type="number" min="0" step="0.0001" value={qty[item.stock_id]||""} onChange={e=>setQty(v=>({...v,[item.stock_id]:e.target.value}))} placeholder="Quantity"/></div>)}</div>
  {!catalog.length&&<p className="text-xs text-slate-500">No active distributor catalogue is linked to this customer account.</p>}
  {catalog.length>0&&<><textarea className={field} rows={2} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)} placeholder="Optional requirements or delivery notes"/><button type="button" disabled={busy} onClick={submit} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"><Send className="mr-1 inline h-3.5 w-3.5"/>Submit request for quotation</button></>}
  <div><div className="flex items-center justify-between"><h4 className="text-sm font-semibold">Your RFQ history</h4><button type="button" className="rounded-lg border px-2 py-1 text-xs" onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3 w-3"/>Refresh</button></div><div className="mt-2 space-y-2">{rfqs.map(r=><article key={r.id} className="rounded-lg bg-slate-50 p-3 text-xs"><strong>{r.rfq_number}</strong> · {r.status}<p className="mt-1 text-slate-500">{(r.lines||[]).map(x=>x.product_name+" × "+x.quantity).join(" · ")}</p></article>)}</div></div>
  {(error||notice)&&<p role={error?"alert":"status"} className={"rounded-lg p-3 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section>;
}
