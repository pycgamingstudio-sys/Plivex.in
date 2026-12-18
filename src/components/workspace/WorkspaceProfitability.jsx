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
  },[workspaceId,month,group]);
  return <section className="space-y-3 rounded-2xl border bg-emerald-50/60 p-4 shadow-sm">
    <h2 className="font-semibold">Reconciled gross margin</h2>
    <label>Group by <select className="rounded-xl border bg-white p-2" value={group} onChange={event=>setGroup(event.target.value)}>
      <option value="product">Product</option><option value="customer">Customer</option>
    </select></label>
    <p className="text-sm">Gross margin equals reconciled invoice revenue less posted cost of goods sold in the same currency. This view covers eligible invoices before returns and operating costs.</p>
    {error?<p role="alert">Could not load the profitability report.</p>:!result?<p role="status">Loading reconciled invoices…</p>:<>
      <p>{result.eligible} of {result.examined} invoices matched both Books journals and inventory valuations.</p>
      {!result.rows.length?<p>No reconciled invoices for this month.</p>:result.rows.map(row=><p key={String(row.group_id)+row.currency_code}>
        {row.label} · Revenue {minorMoney(row.revenue_minor,row.currency_code)} · Cost {minorMoney(row.cogs_minor,row.currency_code)} · Margin {minorMoney(row.margin_minor,row.currency_code)}
      </p>)}
      {!!result.source_journals.length&&<details><summary>Source journal IDs</summary>
        {result.source_journals.map(row=><p key={row.invoice_id} className="break-all text-xs">Invoice {row.invoice_id} · journals {row.entries.join(", ")}</p>)}
        <Link className="text-[#123BB0] underline" to="/workspace/books">Open Books</Link>
      </details>}
    </>}
  </section>;
}
