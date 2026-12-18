import { Link } from "react-router-dom";
import {useEffect,useState} from "react";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";

export default function WorkspaceFixedAssets({workspaceId,month}) {
  const [assets,setAssets]=useState(null);
  const [accounts,setAccounts]=useState([]);
  const [journals,setJournals]=useState([]);
  const [purchaseOrders,setPurchaseOrders]=useState([]);
  const [purchaseOrderWarning,setPurchaseOrderWarning]=useState("");
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    if(!workspaceId)return;
    const controller=new AbortController();
    supabase.from("workspace_fixed_assets").select("id,name,starts_on,cost,residual,useful_months")
      .eq("workspace_id",workspaceId).order("name").limit(200).abortSignal(controller.signal).then(({data,error})=>{
        if(controller.signal.aborted)return;
        if(error)setError("Fixed assets could not load.");
        else setAssets(data||[]);
      });
    return ()=>controller.abort();
  },[workspaceId,revision]);
  useEffect(()=>{
    if(!workspaceId)return;
    let active=true;
    Promise.all([
      supabase.rpc("main_workspace_list_bank_data",{p_workspace_id:workspaceId}),
      supabase.rpc("main_workspace_list_journal_entries",{p_workspace_id:workspaceId}),
      supabase.from("purchase_orders").select("id,supplier_name,status,order_date").eq("workspace_id",workspaceId).eq("status","received").order("order_date",{ascending:false}).limit(100),
    ]).then(([chart,journal,po])=>{
      if(!active)return;
      if(chart.error||chart.data?.ok!==true)throw new Error(chart.error?.message||"Chart of accounts could not load.");
      if(journal.error||journal.data?.ok!==true)throw new Error(journal.error?.message||"Posted Books entries could not load.");
      setAccounts(chart.data.chart_accounts||[]);
      setJournals((journal.data.entries||[]).filter(entry=>entry.status==="posted"));
      if(po.error){setPurchaseOrders([]);setPurchaseOrderWarning("Purchase order linking is unavailable until the Procurement module is enabled. You can still register from a posted Books journal.");}
      else{setPurchaseOrders(po.data||[]);setPurchaseOrderWarning("");}
    }).catch(problem=>{if(active)setError(problem.message||"Fixed asset account options could not load.");});
    return ()=>{active=false;};
  },[workspaceId]);
  async function act(action,id,values) {
    setBusy(true);setError("");setNotice("");
    try {
      const {data,error}=await supabase.rpc("main_workspace_fixed_asset",{w:workspaceId,action,p_asset:id,p_values:values});
      if(error || !data?.ok)throw Error(error?.message || data?.reason || "Could not save.");
      setNotice(action==="register"?"Asset registered.":action==="preview"?"Depreciation this month: "+data.amount:"Draft saved. Review journal "+data.entry_number+" in Books.");
      if(action==="register")refresh(n=>n+1);
    }catch(issue){setError(issue.message);}finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-2xl border bg-purple-50/40 p-4 shadow-sm">
    <h2 className="font-semibold">Fixed assets</h2>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <details>
      <summary className="cursor-pointer font-semibold text-[#123BB0]">+ Add Fixed Asset</summary>
      <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));values.starts_on=values.starts_on+"-01";act("register",crypto.randomUUID(),values);}}>
        <label>Asset name<input className="block w-full rounded-xl border bg-white p-2" name="name" required maxLength={150}/></label>
        <label>Posted acquisition journal<select className="block w-full rounded-xl border bg-white p-2" name="entry" required defaultValue=""><option value="">Select posted Books journal</option>{journals.filter(entry=>entry.lines?.some(line=>Number(line.debit)>0&&accounts.some(account=>account.id===line.account_id&&account.account_type==="asset"&&account.normal_balance==="debit"))).map(entry=><option key={entry.id} value={entry.id}>{entry.entry_number} · {entry.entry_date} · {entry.description}</option>)}</select></label>
        <label>Asset account<select className="block w-full rounded-xl border bg-white p-2" name="asset" required defaultValue=""><option value="">Select asset account</option>{accounts.filter(account=>account.account_type==="asset"&&account.normal_balance==="debit"&&account.is_active!==false).map(account=><option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</select></label>
        <label>Purchase order (optional)<select className="block w-full rounded-xl border bg-white p-2" name="purchase_order_id" defaultValue=""><option value="">No purchase order linked</option>{purchaseOrders.map(order=><option key={order.id} value={order.id}>{order.supplier_name} · {order.order_date} · received</option>)}</select></label>
        <label>First depreciation month<input className="block w-full rounded-xl border bg-white p-2" name="starts_on" type="month" required/></label>
        <label>Acquisition cost<input className="block w-full rounded-xl border bg-white p-2" name="cost" type="number" min="0.0001" step="0.0001" required/></label>
        <label>Residual value<input className="block w-full rounded-xl border bg-white p-2" name="residual" type="number" min="0" step="0.0001" required defaultValue="0"/></label>
        <label>Useful life (months)<input className="block w-full rounded-xl border bg-white p-2" name="months" type="number" min="1" max="600" step="1" required/></label>
        <label>Depreciation expense account<select className="block w-full rounded-xl border bg-white p-2" name="expense" required defaultValue=""><option value="">Select expense account</option>{accounts.filter(account=>account.account_type==="expense"&&account.is_active!==false).map(account=><option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</select></label>
        <label>Accumulated depreciation account<select className="block w-full rounded-xl border bg-white p-2" name="accumulated" required defaultValue=""><option value="">Select contra-asset account</option>{accounts.filter(account=>account.account_type==="asset"&&account.normal_balance==="credit"&&account.is_active!==false).map(account=><option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</select></label>
        <Button className="rounded-xl bg-[#123BB0] sm:col-span-2" disabled={busy||!journals.length||!accounts.length}>Register fixed asset</Button>
      </form>
      {!journals.length&&<p className="mt-2 text-xs text-amber-700">Post the asset acquisition journal in <Link className="underline" to="/workspace/books">Books</Link> first.</p>}{purchaseOrderWarning&&<p role="status" className="mt-2 text-xs text-amber-700">{purchaseOrderWarning}</p>}
    </details>
    <p className="text-sm">Straight-line depreciation spreads cost less residual value over the useful months. Review each draft in Books before posting.</p>
    {assets===null&&!error?<p role="status">Loading fixed assets…</p>:assets?.length===0?<p>No fixed assets registered yet. Use “+ Add Fixed Asset” above to register an asset from a posted Books entry.</p>:assets?.map(asset=><article className="rounded-2xl border bg-white p-3" key={asset.id}>
      <p>{asset.name} · {asset.cost} less {asset.residual} over {asset.useful_months} months</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button className="rounded-xl" variant="outline" disabled={busy} onClick={()=>act("preview",asset.id,{period:month+"-01"})}>Preview for {month}</Button>
        <Button className="rounded-xl bg-[#123BB0]" disabled={busy} onClick={()=>act("draft",asset.id,{period:month+"-01"})}>Create depreciation draft</Button>
      </div>
    </article>)}
  </section>;
}
