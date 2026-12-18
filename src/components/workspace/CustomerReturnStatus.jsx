import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { RefreshCw,PackageCheck } from "lucide-react";

export default function CustomerReturnStatus({portalWorkspace}){
 const [returns,setReturns]=useState([]);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const load=useCallback(async()=>{setBusy(true);setError("");try{const {data,error:rpcError}=await supabase.rpc("global_customer_portal_list_sales_returns",{p_workspace_id:portalWorkspace});if(rpcError)throw rpcError;if(!data?.ok)throw new Error(data?.reason||"Return status unavailable.");setReturns(data.returns||[]);}catch(e){setError(e.message||"Return status unavailable.");}finally{setBusy(false);}},[portalWorkspace]);
 useEffect(()=>{load();},[load]);
 return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
  <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><PackageCheck className="h-5 w-5"/><h3 className="font-semibold">Returns & RMA status</h3></div><button type="button" onClick={load} disabled={busy} className="rounded-lg border px-3 py-2 text-xs"><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
  <p className="mt-1 text-xs text-slate-500">Only returns linked to your verified customer account are shown.</p>
  {error&&<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
  <div className="mt-3 space-y-2">{returns.map(r=><article key={r.return_id} className="rounded-xl border p-3 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{r.rma_number}</strong><span>{r.replacement_status?("Replacement · "+r.replacement_status):"Return received"}</span></div><p className="mt-1 text-slate-500">Invoice {r.invoice_number||"—"} · Credit note {r.credit_note_number||"—"} · {new Date(r.created_at).toLocaleDateString()}</p><p className="mt-1">{r.reason}</p><div className="mt-2 space-y-1">{(r.lines||[]).map((line,i)=><p key={i}>{line.product_name} × {line.returned_quantity} · {line.inspection_status.replaceAll("_"," ")}{line.saleable_quantity!=null?(" · Saleable "+line.saleable_quantity+" / Quarantine "+line.quarantine_quantity+" / Write-off "+line.write_off_quantity):""}</p>)}</div></article>)}{!returns.length&&!error&&<p className="py-2 text-xs text-slate-500">No return requests yet.</p>}</div>
 </section>;
}
