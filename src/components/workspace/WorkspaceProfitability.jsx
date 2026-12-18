import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {supabase} from "@/api/backendClient";

const minorMoney=(value,currency)=>{
  const format=new Intl.NumberFormat(undefined,{style:"currency",currency});
  return format.format(Number(value)/10**format.resolvedOptions().maximumFractionDigits);
};

export default function WorkspaceProfitability({workspaceId,month}) {
  const [group,setGroup]=useState("product");
  const [result,setResult]=useState(null);
  const [error,setError]=useState(false);
  const [currency,setCurrency]=useState("all");
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    if(!workspaceId)return;
    const controller=new AbortController();
    setResult(null);setError(false);
    supabase.rpc("main_workspace_profitability",{w:workspaceId,p_period:month+"-01",p_group:group}).abortSignal(controller.signal).then(({data,error})=>{
      if(controller.signal.aborted)return;
      if(error || !Array.isArray(data?.rows) || !Array.isArray(data?.source_journals) ||
        !data.rows.every(row => /^[A-Z]{3}$/.test(row?.currency_code)) ||
        !data.source_journals.every(row => Array.isArray(row?.entries))) setError(true);
      else setResult(data);
    });
    return ()=>controller.abort();
  },[workspaceId,month,group,revision]);
  const currencies=[...new Set((result?.rows||[]).map(row=>row.currency_code).filter(Boolean))].sort();
  const visibleRows=(result?.rows||[]).filter(row=>currency==="all"||row.currency_code===currency);
  return <section className="space-y-3 rounded-2xl border bg-emerald-50/60 p-4 shadow-sm">
    <h2 className="font-semibold">Reconciled gross margin</h2>
    <div className="flex flex-wrap gap-3"><label>Group by <select className="rounded-xl border bg-white p-2" value={group} onChange={event=>setGroup(event.target.value)}><option value="product">Product</option><option value="customer">Customer</option></select></label><label>Currency <select className="rounded-xl border bg-white p-2" value={currency} onChange={event=>setCurrency(event.target.value)}><option value="all">All currencies (separate totals)</option>{currencies.map(code=><option key={code}>{code}</option>)}</select></label></div>
    <p className="text-sm">Recognized gross margin = reconciled invoice revenue − posted cost of goods sold. Gross margin % = (revenue − cost) ÷ revenue × 100. Returns and operating costs are excluded; currencies are never combined.</p>
    {error?<p role="alert">Could not load the profitability report. <button type="button" className="underline" onClick={()=>setRevision(value=>value+1)}>Retry</button></p>:!result?<p role="status">Loading reconciled invoices…</p>:<>
      <p>{result.eligible} of {result.examined} invoices matched both Books journals and inventory valuations.</p>
      {!visibleRows.length?<p>No reconciled invoices for this month and currency filter.</p>:visibleRows.map(row=><p key={String(row.group_id)+row.currency_code}>
        {row.label} · Revenue {minorMoney(row.revenue_minor,row.currency_code)} · Cost {minorMoney(row.cogs_minor,row.currency_code)} · Recognized gross margin {minorMoney(row.margin_minor,row.currency_code)} · Margin {(Number(row.revenue_minor)>0?(Number(row.margin_minor)/Number(row.revenue_minor)*100):0).toFixed(2)}%
      </p>)}
      {!!result.source_journals.length&&<details><summary>Source journal IDs</summary>
        {result.source_journals.map(row=><p key={row.invoice_id} className="break-all text-xs">Invoice {row.invoice_id} · journals {row.entries.join(", ")}</p>)}
        <Link className="text-[#123BB0] underline" to="/workspace/books">Open Books</Link>
      </details>}
    </>}
  </section>;
}
