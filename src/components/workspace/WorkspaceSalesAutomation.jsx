import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import { BellRing, RefreshCw, Plus } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const primary = "rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const events = [
  ["sales.order_created","Sales order created"],
  ["sales.order_confirmed","Sales order confirmed"],
  ["sales.order_status_changed","Sales order status changed"],
  ["sales.price_approval_required","Price exception needs approval"],
  ["sales.fulfilment_created","Fulfilment created"],
  ["sales.fulfilment_status_changed","Fulfilment status changed"],
  ["sales.fulfilment_tracking_changed","Shipment tracking changed"],
  ["sales.delivery_failed","Delivery failed"],
  ["sales.return_to_sender","Return to sender (RT0)"],
  ["sales.return_recorded","Customer return recorded"],
  ["sales.quote_created","Quotation created"],
  ["sales.quote_status_changed","Quotation status changed"],
  ["invoice.status_changed","Invoice status changed"],
  ["stock.low_stock","Low stock alert"],
];

export default function WorkspaceSalesAutomation({ workspaceId, canManage = false }) {
  const [rules, setRules] = useState([]);
  const [form, setForm] = useState({
    name: "", event_type: "sales.order_created", status_equals: "", stage_equals: "",
    task_title: "", task_description: "", due_in_hours: "24",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!workspaceId || !canManage) return;
    setLoading(true);
    try {
      const { data, error: requestError } = await supabase.rpc("main_workspace_list_sales_automation_rules", { p_workspace_id: workspaceId });
      if (requestError) throw requestError;
      if (!data?.ok) throw new Error(data?.reason || "Automation rules could not be loaded.");
      setRules(data.rules || []);
    } catch (failure) { setError(failure.message || "Automation rules could not be loaded."); }
    finally { setLoading(false); }
  }, [workspaceId, canManage]);

  useEffect(() => { load(); }, [load]);

  const create = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: requestError } = await supabase.rpc("main_workspace_create_sales_automation_rule", {
        p_workspace_id: workspaceId, p_name: form.name, p_event_type: form.event_type,
        p_status_equals: form.status_equals || null, p_stage_equals: form.stage_equals || null,
        p_task_title: form.task_title, p_task_description: form.task_description,
        p_due_in_hours: form.due_in_hours === "" ? null : Number(form.due_in_hours),
        p_timezone: form.timezone,
      });
      if (requestError) throw requestError;
      if (!data?.ok) throw new Error(data?.reason || "Automation rule could not be saved.");
      setNotice("Sales automation rule saved.");
      setForm(v => ({ ...v, name: "", task_title: "", task_description: "" }));
      await load();
    } catch (failure) { setError(failure.message || "Automation rule could not be saved."); }
    finally { setBusy(false); }
  };

  const toggle = async (rule) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: requestError } = await supabase.rpc("main_workspace_set_sales_automation_rule_active", {
        p_workspace_id: workspaceId, p_rule_id: rule.id, p_is_active: !rule.is_active,
      });
      if (requestError) throw requestError;
      if (!data?.ok) throw new Error(data?.reason || "Rule status could not be changed.");
      setNotice(rule.is_active ? "Automation rule paused." : "Automation rule activated.");
      await load();
    } catch (failure) { setError(failure.message || "Rule status could not be changed."); }
    finally { setBusy(false); }
  };

  if (!canManage || !workspaceId) return null;
  return <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><div className="flex items-center gap-2"><BellRing className="h-5 w-5 text-slate-700"/><h2 className="font-semibold">Sales automation</h2></div>
        <p className="mt-1 text-xs text-slate-500">Turn sales events into assigned follow-up tasks. Existing scheduler, retries, dead-letter handling and escalation workers are reused. Financial actions are never automated here.</p></div>
      <button type="button" className={button} disabled={loading || busy} onClick={load}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button>
    </div>
    <form className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2" onSubmit={create}>
      <h3 className="text-sm font-semibold sm:col-span-2">Create event rule</h3>
      <input className={field} required minLength={2} maxLength={100} placeholder="Rule name" value={form.name} onChange={e=>setForm(v=>({...v,name:e.target.value}))}/>
      <select className={field} value={form.event_type} onChange={e=>setForm(v=>({...v,event_type:e.target.value}))}>{events.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      <input className={field} placeholder="Optional status equals condition" maxLength={80} value={form.status_equals} onChange={e=>setForm(v=>({...v,status_equals:e.target.value}))}/>
      <input className={field} placeholder="Optional stage / delivery-state condition" maxLength={80} value={form.stage_equals} onChange={e=>setForm(v=>({...v,stage_equals:e.target.value}))}/>
      <input className={field} required minLength={2} maxLength={160} placeholder="Task title" value={form.task_title} onChange={e=>setForm(v=>({...v,task_title:e.target.value}))}/>
      <input className={field} type="number" min="0" max="720" placeholder="Due in hours (optional)" value={form.due_in_hours} onChange={e=>setForm(v=>({...v,due_in_hours:e.target.value}))}/>
      <textarea className={field+" sm:col-span-2"} rows={2} maxLength={2000} placeholder="Task description" value={form.task_description} onChange={e=>setForm(v=>({...v,task_description:e.target.value}))}/>
      <input className={field} required maxLength={80} placeholder="IANA timezone (e.g. Asia/Kolkata)" value={form.timezone} onChange={e=>setForm(v=>({...v,timezone:e.target.value}))}/>
      <button className={primary} disabled={busy}><Plus className="mr-1 inline h-3.5 w-3.5"/>Save automation rule</button>
    </form>
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Active and paused rules</h3>
      {rules.map(rule=><article key={rule.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs">
        <div className="min-w-0 flex-1"><p className="font-semibold">{rule.name} · {events.find(([value])=>value===rule.event_type)?.[1] || rule.event_type}</p>
          <p className="mt-1 text-slate-500">{rule.action_config?.title} · {rule.runs || 0} runs · {rule.failed_runs || 0} failed</p></div>
        <div className="flex items-center gap-2"><span className={rule.is_active ? "text-emerald-700" : "text-slate-500"}>{rule.is_active ? "Active" : "Paused"}</span>
          <button type="button" className={button} disabled={busy} onClick={()=>toggle(rule)}>{rule.is_active ? "Pause" : "Activate"}</button></div>
      </article>)}
      {!rules.length && <p className="text-xs text-slate-500">No sales automation rules configured.</p>}
    </div>
    {(error || notice) && <p role={error ? "alert" : "status"} className={"rounded-lg p-3 text-xs "+(error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800")}>{error || notice}</p>}
  </section>;
}
