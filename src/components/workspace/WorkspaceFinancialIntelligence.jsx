import WorkspaceProfitability from "./WorkspaceProfitability";
import WorkspaceExpenseClaims from "./WorkspaceExpenseClaims";
import WorkspaceFixedAssets from "./WorkspaceFixedAssets";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { Button } from "@/components/ui/button";

export default function WorkspaceFinancialIntelligence() {
  const {user}=useAuth();
  const workspaceId=user?.workspace_id;
  const [month,setMonth]=useState(()=>new Date().toISOString().slice(0,7));
  const [report,setReport]=useState(null);
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const load=useCallback(async(signal)=>{
    setReport(null);setError("");
    const query=supabase.rpc("main_workspace_budget_report",{w:workspaceId,p_period:month+"-01"});
    const {data,error}=await (signal?query.abortSignal(signal):query);
    if(signal?.aborted)return;
    if(error || !/^[A-Z]{3}$/.test(data?.currency) || !Array.isArray(data?.accounts) ||
      !data.accounts.every(account => Array.isArray(account?.entries)))setError("Could not load the budget report.");
    else setReport(data);
  },[workspaceId,month]);
  useEffect(()=>{
    if(!workspaceId || !month)return;
    const controller=new AbortController();
    void load(controller.signal);
    return ()=>controller.abort();
  },[workspaceId,month,load]);
  const money=value=>value==null?"—":new Intl.NumberFormat(undefined,{style:"currency",currency:report.currency}).format(value);
  async function save(event) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    setSaving(true);setNotice("");setError("");
    try {
      const {error}=await supabase.rpc("main_workspace_save_budget",{w:workspaceId,p_period:month+"-01",p_account:fields.get("account"),p_amount:fields.get("amount")});
      if(error)throw error;
      setNotice("Budget saved.");
      await load();
    } catch {setError("Could not save the budget.");}
    finally {setSaving(false);}
  }
  return <div className="mx-auto max-w-4xl space-y-4 p-4">
    <h1 className="text-2xl font-bold">Financial Intelligence</h1>
    <div className="flex flex-wrap gap-3">
      <Link className="text-[#123BB0] underline" to="/platform/finance/analytics">Cash forecast and business health</Link>
      <Link className="text-[#123BB0] underline" to="/workspace/financial-intelligence/entities">Entity consolidation</Link>
    </div>
    <section className="space-y-3 rounded-2xl border bg-blue-50/50 p-4 shadow-sm">
      <h2 className="font-semibold">Budget vs actual</h2>
      <label>Report month <input className="rounded-xl border bg-white p-2" type="month" value={month} disabled={saving} onChange={event=>{if(event.target.value)setMonth(event.target.value);}}/></label>
      {error&&<p role="alert">{error} <button type="button" onClick={()=>load()}>Retry</button></p>}
      {notice&&<p role="status">{notice}</p>}
      {!report&&!error&&<p role="status">Loading budget and ledger entries…</p>}
      {report&&!report.accounts.length&&<p>Add an income or expense account to start setting budgets.</p>}
      {Boolean(report?.accounts.length)&&<>
        <form className="flex flex-wrap items-end gap-3" onSubmit={save}>
          <label>Account<select className="block rounded-xl border bg-white p-2" name="account">{report.accounts.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label>Monthly budget ({report.currency})<input className="block rounded-xl border bg-white p-2" name="amount" type="number" min="0" step=".0001" required/></label>
          <Button className="rounded-xl bg-[#123BB0]" disabled={saving}>Save budget</Button>
        </form>
        <p className="text-sm">Variance equals posted actual minus budget. Revenue uses credits less debits. Expenses use debits less credits.</p>
        {report.accounts.map(account=><details key={account.id} className="rounded-2xl border bg-white p-3">
          <summary>{account.name} · Budget {money(account.budget)} · Actual {money(account.actual)} · Variance {money(account.variance)}</summary>
          {account.missing_fx>0&&<p role="status">{account.missing_fx} ledger lines lack a usable exchange-rate snapshot. The actual is partial.</p>}
          <p>Showing up to 20 source journal entries from {account.line_count} ledger lines.</p>
          {account.entries.map(entry=><p key={entry.entry_id}>{entry.entry_number} · {entry.entry_date} · {money(entry.amount)}</p>)}
          <Link className="text-[#123BB0] underline" to="/workspace/books">Open Books</Link>
        </details>)}
      </>}
    </section>
    <WorkspaceProfitability workspaceId={workspaceId} month={month} />
    <div id="module-claims" tabIndex={-1} className="scroll-mt-36"><WorkspaceExpenseClaims workspaceId={workspaceId} userId={user?.id} currencyCode={user?.currency_code||"INR"} canReview={["owner","admin","manager","accountant"].includes(user?.role)} /></div>
    <WorkspaceFixedAssets workspaceId={workspaceId} month={month} />
  </div>;
}
