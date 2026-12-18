import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { BarChart3,RefreshCw,TrendingUp,Users,PackageCheck } from "lucide-react";

const panel="rounded-xl border border-slate-200 bg-white p-4";
const money=(value,currency)=>{try{return new Intl.NumberFormat(undefined,{style:"currency",currency:currency||"INR",maximumFractionDigits:2}).format(Number(value||0));}catch{return String(value??0)+" "+(currency||"");}};
const start=()=>{const d=new Date();d.setDate(d.getDate()-180);return d.toISOString().slice(0,10);};
export default function WorkspaceSalesIntelligence({workspaceId,role,currency}){
 const [from,setFrom]=useState(start);const [to,setTo]=useState(new Date().toISOString().slice(0,10));
 const [data,setData]=useState(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const load=useCallback(async()=>{if(!workspaceId||!["admin","manager","accountant"].includes(role))return;setBusy(true);setError("");try{
  const {data:result,error:rpcError}=await supabase.rpc("main_workspace_sales_intelligence",{p_workspace_id:workspaceId,p_from:from,p_to:to});
  if(rpcError)throw rpcError;if(!result?.ok)throw new Error(result?.reason||"Sales intelligence unavailable.");setData(result);
 }catch(e){setError(e.message||"Sales intelligence unavailable.");}finally{setBusy(false);}},[workspaceId,role,from,to]);
 useEffect(()=>{load();},[load]);
 if(!["admin","manager","accountant"].includes(role))return null;
 const summary=data?.summary||{};
 return <section className="space-y-4 rounded-2xl border bg-slate-50 p-4 sm:p-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="flex items-center gap-2"><BarChart3 className="h-5 w-5"/><h2 className="font-semibold">Sales intelligence</h2></div><p className="mt-1 text-xs text-slate-500">Workspace-scoped actuals, customer value and indicative forecasts.</p></div>
   <button type="button" onClick={load} disabled={busy} className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50"><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
  <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs">From<input type="date" className="mt-1 w-full rounded-lg border bg-white p-2" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="text-xs">To<input type="date" className="mt-1 w-full rounded-lg border bg-white p-2" value={to} onChange={e=>setTo(e.target.value)}/></label></div>
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
  {busy&&!data?<p className="text-xs text-slate-500">Loading verified workspace figures…</p>:data&&<>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    {[["Invoices",summary.invoice_count],["Paid invoices",summary.paid_invoice_count],["Open invoices",summary.open_invoice_count],["Sales orders",summary.sales_order_count]].map(([label,value])=><div key={label} className={panel}><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value??"—"}</p></div>)}
   </div>
   <div className="grid gap-4 lg:grid-cols-2">
    <div className={panel}><h3 className="flex items-center gap-2 text-sm font-semibold"><TrendingUp className="h-4 w-4"/>Monthly actuals</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-xs"><thead className="text-slate-500"><tr><th className="pb-2">Month</th><th>Currency</th><th>Invoices</th><th>Invoice value</th><th>Orders</th><th>Order value</th></tr></thead><tbody>{(data.monthly_actuals||[]).map((r,i)=><tr key={r.month+r.currency+i} className="border-t"><td className="py-2">{r.month}</td><td>{r.currency}</td><td>{r.invoice_count}</td><td>{money(r.invoice_total,r.currency)}</td><td>{r.order_count}</td><td>{money(r.order_total,r.currency)}</td></tr>)}</tbody></table>{!data.monthly_actuals?.length&&<p className="py-3 text-slate-500">No actual sales in this date range.</p>}</div></div>
    <div className={panel}><h3 className="flex items-center gap-2 text-sm font-semibold"><Users className="h-4 w-4"/>Top customers · lifetime invoiced value</h3><div className="mt-3 space-y-2">{(data.top_customers||[]).map(r=><div key={(r.client_id||"unknown")+r.currency} className="flex justify-between gap-3 border-b pb-2 text-xs"><span>{r.client_name} · {r.invoice_count} invoices</span><strong>{money(r.lifetime_invoice_value,r.currency)}</strong></div>)}{!data.top_customers?.length&&<p className="text-xs text-slate-500">No customer invoice history yet.</p>}</div></div>
    <div className={panel}><h3 className="flex items-center gap-2 text-sm font-semibold"><PackageCheck className="h-4 w-4"/>Product margin estimate</h3><p className="mt-1 text-[11px] text-slate-500">Uses current purchase cost as an estimate, not historical landed cost.</p><div className="mt-3 space-y-2">{(data.product_profitability_estimate||[]).map(r=><div key={r.stock_id||r.product_name} className="flex justify-between gap-3 border-b pb-2 text-xs"><span>{r.product_name} · {r.units_sold} units</span><strong>{money(r.estimated_margin,r.currency)}</strong></div>)}{!data.product_profitability_estimate?.length&&<p className="text-xs text-slate-500">No linked product sales yet.</p>}</div></div>
    <div className={panel}><h3 className="text-sm font-semibold">Demand & stockout forecast</h3><p className="mt-1 text-[11px] text-slate-500">Monthly demand estimate from the previous three completed months.</p><div className="mt-3 space-y-2">{(data.product_demand_forecast||[]).map(r=><div key={r.stock_id} className="flex justify-between gap-3 border-b pb-2 text-xs"><span>{r.product_name} · {Number(r.forecast_units_per_month).toFixed(2)} units/month</span><strong className={r.stockout_risk?"text-rose-700":"text-emerald-700"}>{r.stockout_risk?"Stockout risk":Number(r.estimated_months_of_stock).toFixed(1)+" months stock"}</strong></div>)}{!data.product_demand_forecast?.length&&<p className="text-xs text-slate-500">No recent linked product sales.</p>}</div></div>\n   <div className={panel}><h3 className="text-sm font-semibold">Indicative forecast · next 3 months</h3><p className="mt-1 text-[11px] text-slate-500">Separate from actuals; trailing three completed-month average.</p><div className="mt-3 space-y-2">{(data.forecast||[]).map(r=><div key={r.month+r.currency} className="flex justify-between gap-3 border-b pb-2 text-xs"><span>{r.month} · {r.currency}</span><strong>{money(r.forecast_invoice_value,r.currency)}</strong></div>)}{!data.forecast?.length&&<p className="text-xs text-slate-500">Not enough invoice history for a forecast.</p>}</div></div>
   </div>
   <p className="text-[11px] text-slate-500">{data.forecast_disclaimer}</p>
  </>}
 </section>;
}
