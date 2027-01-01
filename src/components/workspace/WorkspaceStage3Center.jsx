import { Link, useSearchParams } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import { useBrandedDialog } from "@/components/ui/branded-dialog";
import { useAuth } from "@/lib/AuthContext";
import { CheckCircle2, Clock3, Copy, FileLock2, Link2, Pause, Play, RefreshCw, Trash2, UploadCloud, Webhook } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary = "rounded-lg bg-violet-700 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const EVENT_TYPES = [
  ["business.task_created", "Task created"],
  ["business.ticket_created", "Support ticket created"],
  ["business.contract_signed", "Contract signed"],
  ["business.deal_updated", "Deal updated"],
  ["business.campaign_queued", "Campaign queued"],
  ["business.payroll_finalized", "Payroll finalized"],
  ["business.import_applied", "Import applied"],
  ["invoice.created", "Invoice created"],
  ["invoice.status_changed", "Invoice status changed"],
  ["lead.created", "Lead created"],
  ["lead.stage_changed", "Lead stage changed"],
  ["expense.created", "Expense created"],
  ["stock.low_stock", "Stock reaches low-stock threshold"],
  ["integration.webhook_received", "Signed webhook received"],
];
const SHOPIFY_EVENTS = [["orders/create","Order created"],["orders/updated","Order updated"],["products/create","Product created"],["products/update","Product updated"],["inventory_levels/update","Inventory level updated"]];
const CUSTOM_EVENTS = EVENT_TYPES.filter(([value]) => value !== "integration.webhook_received" && !value.startsWith("business."));
const STATUS_LABELS = {
  available: "Available",
  setup_required: "Setup required",
  awaiting_provider_access: "Awaiting provider access",
  sandbox_tested: "Sandbox tested",
  live_verified: "Live verified",
};
const localDateInputValue = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const encodeFile = async (file) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

export function AutomationCard(){
  const {user}=useAuth();
  const [status,setStatus]=useState(null);
  useEffect(()=>{
    let live=true;
    if(user?.workspace_id && ["admin","manager"].includes(user.role))
      supabase.rpc("main_workspace_automation_summary",{w:user.workspace_id}).then(r=>{if(live)setStatus(r);});
    return()=>{live=false;};
  },[user?.workspace_id,user?.role]);
  if(!status?.data)return null;
  return <section className="rounded-xl border bg-white p-4"><h2>Automation</h2>
    <p>{status.data.retrying} retrying · {status.data.needs_review} need review</p>
    <Link className="text-violet-700 underline" to="/platform/integrations/automation-rules">Open rules and run history</Link></section>;
}

export default function WorkspaceStage3Center({ section }) {
  const [params]=useSearchParams();
  const { user } = useAuth();
  const { confirm } = useBrandedDialog();
  const [vaultBytes,setVaultBytes]=useState(null);
  const [integrations, setIntegrations] = useState([]);
  const [rules, setRules] = useState([]);
  const [leadQualification, setLeadQualification] = useState(false);
  const [tasks, setTasks] = useState([]);
  const [runs, setRuns] = useState([]);
  const [failedEvents, setFailedEvents] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [preferences, setPreferences] = useState({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", reminders_enabled: true, quiet_hours_start: "22:00:00", quiet_hours_end: "08:00:00", escalation_enabled: false, escalation_after_hours: 24 });
  const [documents, setDocuments] = useState([]);
  const [cleanupPending, setCleanupPending] = useState([]);
  const [webhookData, setWebhookData] = useState({ subscriptions: [], events: [], attempts: [] });
  const [webhookProvider, setWebhookProvider] = useState("shopify");
  const [webhookLabel, setWebhookLabel] = useState("Shopify webhook");
  const [webhookEvents, setWebhookEvents] = useState(["orders/create"]);
  const [createdWebhook, setCreatedWebhook] = useState(null);
  const [name, setName] = useState("");
  const [eventType, setEventType] = useState("invoice.created");
  const [triggerType, setTriggerType] = useState("event");
  const [scheduleFrequency, setScheduleFrequency] = useState("daily");
  const [scheduleTimeLocal, setScheduleTimeLocal] = useState("09:00");
  const [scheduleDays, setScheduleDays] = useState([1,3,5]);
  const [preview, setPreview] = useState(null);
  const [preferenceDraft, setPreferenceDraft] = useState(null);
  const [statusCondition, setStatusCondition] = useState("");
  const [stageCondition, setStageCondition] = useState("");
  const [providerCondition, setProviderCondition] = useState("");
  const [webhookEventCondition, setWebhookEventCondition] = useState("");
  const [includeApproval, setIncludeApproval] = useState(false);
  const approvalReview = triggerType !== "event" ? "" : ({ "business.contract_signed":"invoice_issue", "business.deal_updated":"invoice_issue",
    "business.campaign_queued":"campaign_send", "business.import_applied":"file_export" })[eventType] || "";
  const [taskTitle, setTaskTitle] = useState("Review business event");
  const [taskDescription, setTaskDescription] = useState("");
  const [dueHours, setDueHours] = useState("24");
  const [category, setCategory] = useState("general");
  const [retentionUntil, setRetentionUntil] = useState("");
  const supplierScope = params.get("supplier");
  const initialSupplier = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(supplierScope || "") ? supplierScope : "";
  const [scopeType, setScopeType] = useState(initialSupplier ? "supplier" : "workspace");
  const [scopeId, setScopeId] = useState(initialSupplier);
  const [versionOfDocumentId, setVersionOfDocumentId] = useState("");
  const [legalHoldReason, setLegalHoldReason] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const invoke = useCallback(async (body) => {
    const { data, error: invokeError } = await supabase.functions.invoke("workspace-stage3", { body });
    if (invokeError) {
      let message = invokeError.message;
      try { message = (await invokeError.context.clone().json()).error || message; } catch { /* retain SDK error */ }
      throw new Error(message);
    }
    if (data?.ok === false) throw new Error(data.error || "Request failed.");
    return data;
  }, []);

  const refresh = useCallback(async () => {
    if (section === "integration-registry") {
      const result = await invoke({ action: "integrations.list" });
      setIntegrations(result.integrations || []);
      if (["admin", "manager"].includes(user?.role)) {
        const hooks = await invoke({ action: "webhooks.list" });
        setWebhookData({ subscriptions: hooks.subscriptions || [], events: hooks.events || [], attempts: hooks.attempts || [] });
      }
    } else if (section === "automation-rules") {
      const result = await invoke({ action: "automation.list" });
      setRules(result.rules || []);
      setTasks(result.tasks || []);
      setRuns(result.runs || []);
      setFailedEvents(result.failedEvents || []);
      setNotifications(result.notifications || []);
      setPreferences(result.preferences || preferences);
      setPreferenceDraft((current) => current || { ...result.preferences, quiet_hours_start: String(result.preferences?.quiet_hours_start || "22:00").slice(0,5), quiet_hours_end: String(result.preferences?.quiet_hours_end || "08:00").slice(0,5) });
    } else if (section === "document-vault") {
      const result = await invoke({ action: "vault.list" });
      setDocuments(result.documents || []);
      if(user?.role==="admin"){
        const usage=await supabase.rpc("workspace_vault_usage_with_chat");
        setVaultBytes(usage.error?null:usage.data);
      }
      if (["admin","manager"].includes(user?.role)) {
        const cleanup = await invoke({ action: "vault.cleanup.list" });
        setCleanupPending(cleanup.pending || []);
      } else setCleanupPending([]);
    }
  }, [invoke, section, user?.role]);

  useEffect(() => { refresh().catch((caught) => setError(caught.message || "Could not load this workspace tool.")); }, [refresh]);

  const run = async (work, success) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); if (success) setNotice(success); await refresh(); }
    catch (caught) { setError(caught.message || "The operation could not be completed."); }
    finally { setBusy(false); }
  };

  const automationPayload = () => ({
    name, triggerType, eventType, conditions: {
      ...(eventType === "invoice.status_changed" && statusCondition.trim() ? { status_equals: statusCondition.trim() } : {}),
      ...(eventType === "lead.stage_changed" && stageCondition ? { stage_equals: stageCondition } : {}),
      ...(eventType === "integration.webhook_received" && providerCondition ? { provider_key_equals: providerCondition } : {}),
      ...(eventType === "integration.webhook_received" && webhookEventCondition.trim() ? { webhook_event_type_equals: webhookEventCondition.trim() } : {}),
    },
    actionType: "create_task", timezone: preferenceDraft?.timezone || preferences.timezone || "UTC",
    scheduleFrequency, scheduleTimeLocal, scheduleDays: scheduleFrequency === "weekly" ? scheduleDays : null,
    actionConfig: { title: taskTitle, description: taskDescription, due_in_hours: dueHours === "" ? null : Number(dueHours), ...(includeApproval && approvalReview ? {approval_review:approvalReview} : {}), ...(triggerType === "event" && eventType === "lead.created" && leadQualification ? { propose_lead_qualification: true } : {}) },
  });
  const createRule = (event) => {
    event.preventDefault();
    setPreview(null);
    return run(() => invoke({ action: "automation.create", ...automationPayload() }), "Automation rule saved.");
  };
  const previewRule = async () => {
    setBusy(true); setError(""); setNotice("");
    try { const result = await invoke({ action: "automation.preview", ...automationPayload() }); setPreview(result); }
    catch (caught) { setError(caught.message || "Could not preview this automation."); }
    finally { setBusy(false); }
  };
  const savePreferences = (event) => {
    event.preventDefault();
    return run(async () => {
      const result = await invoke({ action: "automation.preferences.save", timezone: preferenceDraft.timezone, remindersEnabled: preferenceDraft.reminders_enabled, quietHoursStart: preferenceDraft.quiet_hours_start, quietHoursEnd: preferenceDraft.quiet_hours_end, escalationEnabled: preferenceDraft.escalation_enabled, escalationAfterHours: preferenceDraft.escalation_after_hours });
      setPreferences(result.preferences);
      setPreferenceDraft({ ...result.preferences, quiet_hours_start: String(result.preferences.quiet_hours_start).slice(0,5), quiet_hours_end: String(result.preferences.quiet_hours_end).slice(0,5) });
    }, "Reminder and escalation preferences saved.");
  };
  const toggleScheduleDay = (day) => setScheduleDays((current) => current.includes(day) ? current.filter((value) => value !== day) : [...current, day].sort());

  const createWebhook = (event) => {
    event.preventDefault();
    return run(async () => {
      const result = await invoke({ action: "webhooks.create", providerKey: webhookProvider, label: webhookLabel, eventTypes: webhookEvents });
      setCreatedWebhook(result);
    }, webhookProvider === "custom"
      ? "Custom webhook created. Copy its signing secret now; it is shown only once."
      : "Shopify webhook endpoint created. Configure SHOPIFY_API_SECRET in Supabase Edge Function secrets before sending live events.");
  };
  const copyText = async (value) => {
    try { await navigator.clipboard.writeText(value); setNotice("Copied to clipboard."); }
    catch { setError("Clipboard access is unavailable. Select and copy the value manually."); }
  };
  const toggleWebhookEvent = (value) => setWebhookEvents((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);

  const uploadDocument = async (event) => {
    event.preventDefault();
    if (!file) { setError("Choose a document first."); return; }
    if (file.size < 1 || file.size > 10 * 1024 * 1024) { setError("Documents must be between 1 byte and 10 MB."); return; }
    await run(async () => {
      await invoke({ action: "vault.upload", fileName: file.name, mimeType: file.type, category, retentionUntil: retentionUntil || null, scopeType, scopeId: scopeType === "workspace" ? null : scopeId, versionOfDocumentId: versionOfDocumentId || null, fileBase64: await encodeFile(file) });
      setFile(null);
      setRetentionUntil("");
      setScopeId("");
      setVersionOfDocumentId("");
    }, "Document stored in the private workspace vault.");
  };

  const downloadDocument = (id) => run(async () => {
    const result = await invoke({ action: "vault.download", documentId: id });
    window.location.assign(result.signedUrl);
  });
  const removeDocument = (id) => run(async () => {
    const result = await invoke({ action: "vault.delete", documentId: id });
    setNotice(result.storageCleanupPending
      ? "Document record deleted. Private storage cleanup is queued for an administrator retry."
      : "Document deleted from the private vault.");
  });
  const retryStorageCleanup = () => run(async () => {
    const result = await invoke({ action: "vault.cleanup.retry" });
    setNotice(result.failed
      ? `Storage cleanup: ${result.completed} completed, ${result.failed} still pending.`
      : `Storage cleanup completed for ${result.completed} queued file(s).`);
  });
  const setSupplierShare = async (document) => {
    const shared = !document.supplier_portal_shared;
    if (shared && !(await confirm("Share this file version with the approved supplier’s verified account?", { title: "Share with supplier?", confirmLabel: "Share file" }))) return;
    return run(async () => {
      const result = await invoke({ action: "vault.supplier-share", documentId: document.id, shared });
      setNotice(result.shared ? "File shared with the supplier." : "Supplier access removed.");
    });
  };
  const setDocumentHold = (document, legalHold) => run(async () => {
    if (legalHold && legalHoldReason.trim().length < 3) throw new Error("Enter a reason of at least 3 characters for the legal hold.");
    await invoke({ action: "vault.legal_hold", documentId: document.id, legalHold, reason: legalHold ? legalHoldReason : "Released by workspace administrator" });
    setLegalHoldReason("");
  }, legalHold ? "Legal hold enabled." : "Legal hold released.");

  if (!["admin", "manager", "accountant"].includes(user?.role)) {
    return <section className="rounded-xl border bg-white p-4 text-sm text-slate-600">This workspace tool is not available for your current role.</section>;
  }

  return <div className="space-y-4">
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <div className="flex justify-end"><button className={secondary} disabled={busy} onClick={() => refresh().catch((caught) => setError(caught.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>

    {section === "integration-registry" && <div className="space-y-4">
      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2"><Link2 className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Integration registry</h2></div>
        <p className="mt-1 text-xs text-slate-500">A single status register for supported providers. Statuses are not manually promoted to live; live verification requires a real server-side provider check.</p>
        <div className="mt-4 space-y-2">{integrations.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3">
          <div><p className="text-sm font-semibold">{({shopify:"Shopify",whatsapp_cloud:"WhatsApp Cloud",cashfree:"Cashfree",paddle:"Paddle",public_api:"Plivex Public API",custom_webhooks:"Custom webhooks"})[item.provider_key] || item.provider_key}</p><p className="text-xs text-slate-500">{item.account_label || "No provider account connected"} · Health: {item.health_status || "unknown"}</p>{item.granted_scopes?.length>0 && <p className="mt-1 text-xs text-slate-500">Granted scopes: {item.granted_scopes.join(", ")}</p>}{item.credential_secret_name && <p className="mt-1 text-xs text-slate-500">Secret reference: {item.credential_secret_name}{item.credential_expires_at ? " · expires "+new Date(item.credential_expires_at).toLocaleDateString() : ""}</p>}{item.last_success_at && <p className="mt-1 text-xs text-emerald-700">Last success: {new Date(item.last_success_at).toLocaleString()}</p>}{item.last_error_at && <p className="mt-1 text-xs text-amber-700">Last error: {new Date(item.last_error_at).toLocaleString()}</p>}{item.last_error_code && <p className="mt-1 text-xs text-amber-700">Last check: {item.last_error_code}</p>}</div>
          <span className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700">{STATUS_LABELS[item.status] || "Setup required"}</span>
        </article>)}</div>
      </section>
      {["admin","manager"].includes(user?.role) && <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2"><Webhook className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Signed inbound webhooks</h2></div>
        <p className="mt-1 text-xs text-slate-500">Shopify and custom events are verified server-side. Secrets are held in Supabase Vault, never placed in the endpoint URL, and shown only once when created.</p>
        <form onSubmit={createWebhook} className="mt-4 grid gap-2 sm:grid-cols-2">
          <select className={field} value={webhookProvider} onChange={(e) => { setWebhookProvider(e.target.value); setWebhookEvents(e.target.value === "shopify" ? ["orders/create"] : ["invoice.created"]); }}>
            <option value="shopify">Shopify</option><option value="custom">Custom signed webhook</option>
          </select>
          <input className={field} required minLength={2} maxLength={100} value={webhookLabel} onChange={(e) => setWebhookLabel(e.target.value)} placeholder="Webhook label"/>
          <div className="sm:col-span-2 grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
            {(webhookProvider === "shopify" ? SHOPIFY_EVENTS : CUSTOM_EVENTS).map(([value,label]) => <label key={value} className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={webhookEvents.includes(value)} onChange={() => toggleWebhookEvent(value)}/>{label}
            </label>)}
          </div>
          <button className={primary+" sm:col-span-2"} disabled={busy || webhookEvents.length < 1 || webhookEvents.length > 8}>Create webhook subscription</button>
        </form>
        {createdWebhook && <div className="mt-4 space-y-2 rounded-xl border border-violet-200 bg-violet-50 p-3">
          <p className="text-sm font-semibold">Webhook endpoint</p>
          <div className="flex gap-2"><input readOnly className={field} value={createdWebhook.endpointUrl}/><button className={secondary} onClick={() => copyText(createdWebhook.endpointUrl)}><Copy className="h-4 w-4"/></button></div>
          {createdWebhook.secret ? <>
            <label className="block text-xs font-semibold text-slate-600">Custom webhook signing secret (shown once)</label>
            <div className="flex gap-2"><input readOnly type="password" className={field} value={createdWebhook.secret}/><button className={secondary} onClick={() => copyText(createdWebhook.secret)}><Copy className="h-4 w-4"/></button></div>
          </> : <p className="text-xs text-amber-700">Shopify signs webhooks with the app-level client secret. Add SHOPIFY_API_SECRET to Supabase Edge Function secrets; do not paste it into this page, the frontend or GitHub.</p>}
        </div>}
        <div className="mt-5 space-y-2">
          <h3 className="text-sm font-semibold">Subscriptions</h3>
          {webhookData.subscriptions.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-3">
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{item.label} · {item.provider_key}</p><p className="text-xs text-slate-500">{item.event_types.join(", ")} · {item.is_active ? "Active" : "Paused"}</p>{item.last_received_at && <p className="text-xs text-slate-500">Last received {new Date(item.last_received_at).toLocaleString()}</p>}
              {item.endpoint_url && <div className="mt-2 flex gap-2"><input readOnly className={field+" text-xs"} value={item.endpoint_url}/><button className={secondary} onClick={() => copyText(item.endpoint_url)} aria-label="Copy webhook endpoint"><Copy className="h-4 w-4"/></button></div>}
            </div>
            <button className={secondary} disabled={busy} onClick={() => run(() => invoke({ action: "webhooks.pause", subscriptionId: item.id, isActive: !item.is_active }), item.is_active ? "Webhook paused." : "Webhook enabled.")}>{item.is_active ? <><Pause className="mr-1 inline h-3.5 w-3.5"/>Pause</> : <><Play className="mr-1 inline h-3.5 w-3.5"/>Enable</>}</button>
          </article>)}
          {!webhookData.subscriptions.length && <p className="py-2 text-xs text-slate-500">No webhook subscriptions configured.</p>}
        </div>
        <div className="mt-5 space-y-2">
          <h3 className="text-sm font-semibold">Webhook event log and dead letters</h3>
          {webhookData.events.map((item) => <article key={item.id} className="border-t py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-sm font-semibold">{item.provider_key} · {item.event_type}</p><p className="text-xs text-slate-500">Event {item.provider_event_id} · {item.status} · {item.attempt_count} attempts</p>{item.last_error_code && <p className="text-xs text-amber-700">{item.last_error_code}</p>}</div>
              {item.status === "dead_letter" && <button className={secondary} disabled={busy} onClick={() => run(() => invoke({ action: "webhooks.replay", eventId: item.id }), "Webhook event queued for retry.")}>Replay</button>}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">{webhookData.attempts.filter((attempt) => attempt.event_id === item.id).slice(0,4).map((attempt) => <span key={attempt.id} className="rounded border px-2 py-1 text-[11px] text-slate-600">Attempt {attempt.attempt_no}: {attempt.status}</span>)}</div>
          </article>)}
          {!webhookData.events.length && <p className="py-2 text-xs text-slate-500">No webhook events received yet.</p>}
        </div>
      </section>}
    </div>}

    {section === "automation-rules" && <div className="space-y-4">
      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2"><Clock3 className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Deterministic automation rules</h2></div>
        <p className="mt-1 text-xs text-slate-500">Rules respond to recorded business events and create review tasks. They do not send messages, issue invoices, change payments or post accounting entries.</p>
        <form onSubmit={createRule} className="mt-4 grid gap-2 sm:grid-cols-2">
          <input className={field} required minLength={2} maxLength={100} placeholder="Rule name" value={name} onChange={(e) => setName(e.target.value)}/>
          <select className={field} value={triggerType} onChange={(e) => { setTriggerType(e.target.value); setPreview(null); }}>
            <option value="event">Business event</option><option value="schedule">Daily / weekly schedule</option>
          </select>
          {triggerType === "event" ? <select className={field+" sm:col-span-2"} value={eventType} onChange={(e) => setEventType(e.target.value)}>{EVENT_TYPES.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select> : <>
            <select className={field} value={scheduleFrequency} onChange={(e) => setScheduleFrequency(e.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option></select>
            <label className="text-xs text-slate-600">Local time<input className={field+" mt-1"} type="time" value={scheduleTimeLocal} onChange={(e) => setScheduleTimeLocal(e.target.value)}/></label>
            {scheduleFrequency === "weekly" && <div className="sm:col-span-2 flex flex-wrap gap-3 rounded-lg border p-3">{[[1,"Mon"],[2,"Tue"],[3,"Wed"],[4,"Thu"],[5,"Fri"],[6,"Sat"],[7,"Sun"]].map(([day,label]) => <label key={day} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={scheduleDays.includes(day)} onChange={() => toggleScheduleDay(day)}/>{label}</label>)}</div>}
          </>}
          {triggerType === "event" && eventType === "lead.created" && <label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={leadQualification} onChange={event => setLeadQualification(event.target.checked)} />Propose lead qualification for an admin to review</label>}
          {triggerType === "event" && (eventType === "invoice.status_changed" || eventType.startsWith("business.")) && <label className="text-xs text-slate-600 sm:col-span-2">Only when status equals (optional)<input className={field+" mt-1"} maxLength={40} placeholder="e.g. overdue" value={statusCondition} onChange={(e) => setStatusCondition(e.target.value)}/></label>}
          {triggerType === "event" && eventType === "lead.stage_changed" && <label className="text-xs text-slate-600 sm:col-span-2">Only when lead enters stage<select className={field+" mt-1"} value={stageCondition} onChange={(e) => setStageCondition(e.target.value)}><option value="">Any stage</option>{["new","qualified","proposal","negotiation","won","lost"].map((stage) => <option key={stage} value={stage}>{stage}</option>)}</select></label>}
          {triggerType === "event" && eventType === "integration.webhook_received" && <>
            <label className="text-xs text-slate-600">Provider<select className={field+" mt-1"} value={providerCondition} onChange={(e) => setProviderCondition(e.target.value)}><option value="">Any configured provider</option><option value="shopify">Shopify</option><option value="custom">Custom signed webhook</option></select></label>
            <label className="text-xs text-slate-600">Provider event type (optional)<input className={field+" mt-1"} maxLength={120} placeholder="e.g. orders/create" value={webhookEventCondition} onChange={(e) => setWebhookEventCondition(e.target.value)}/></label>
          </>}
          {approvalReview && <label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={includeApproval}
            onChange={event => setIncludeApproval(event.target.checked)} />Also submit {approvalReview.replaceAll("_", " ")} for review in Workspace Approvals</label>}
          <input className={field+" sm:col-span-2"} required minLength={2} maxLength={160} placeholder="Task title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)}/>
          <input className={field+" sm:col-span-2"} maxLength={2000} placeholder="Task description (optional)" value={taskDescription} onChange={(e) => setTaskDescription(e.target.value)}/>
          <label className="text-xs text-slate-600">Due in hours (optional)<input className={field+" mt-1"} type="number" min="0" max="720" step="1" value={dueHours} onChange={(e) => setDueHours(e.target.value)}/></label>
          <div className="flex gap-2 self-end"><button type="button" className={secondary} disabled={busy || (triggerType === "schedule" && scheduleFrequency === "weekly" && scheduleDays.length === 0)} onClick={previewRule}>Dry-run preview</button><button className={primary} disabled={busy || (triggerType === "schedule" && scheduleFrequency === "weekly" && scheduleDays.length === 0)}>Create rule</button></div>
        </form>
        {preview && <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-xs text-slate-700"><p className="font-semibold">Dry-run only — no data was changed.</p><p className="mt-1">Trigger: {preview.triggerType}{preview.nextRunAt ? " · Next run "+new Date(preview.nextRunAt).toLocaleString() : ""}</p><p>Task: {preview.taskPreview?.title}{preview.taskPreview?.due_at ? " · Due "+new Date(preview.taskPreview.due_at).toLocaleString() : ""}</p>{preview.requiresApproval && <p>{preview.approvalReview ? "A matching approved workspace policy puts this request in Workspace Approvals. The action still needs human execution." : "An admin must approve before the lead moves to Qualified."}</p>}<p>External messages: No · Financial writes: No</p></div>}
        <div className="mt-4 space-y-2">{rules.filter(rule=>!params.get("rule") || rule.id===params.get("rule")).map((rule) => <article key={rule.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-3">
          <div><p className="text-sm font-semibold">{rule.name}</p><p className="text-xs text-slate-500">{rule.trigger_type === "schedule" ? rule.schedule_frequency+" at "+String(rule.schedule_time_local).slice(0,5)+" ("+rule.timezone+")" : rule.event_type} · {rule.action_type} · {rule.is_active ? "Active" : "Paused"}</p>{rule.next_run_at && <p className="text-xs text-slate-500">Next run {new Date(rule.next_run_at).toLocaleString()}</p>}</div>
          <button className={secondary} disabled={busy} onClick={() => run(() => invoke({ action: "automation.pause", ruleId: rule.id, isActive: !rule.is_active }), rule.is_active ? "Rule paused." : "Rule enabled.")}>{rule.is_active ? <><Pause className="mr-1 inline h-3.5 w-3.5"/>Pause</> : <><Play className="mr-1 inline h-3.5 w-3.5"/>Enable</>}</button>
        </article>)}</div>
      </section>
      <LeadApprovalQueue key={user?.workspace_id} workspaceId={user?.workspace_id} role={user?.role} userId={user?.id} />
      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <h2 className="font-semibold">Timezone, reminders and escalation</h2>
        <form onSubmit={savePreferences} className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-slate-600">IANA timezone<input className={field+" mt-1"} value={preferenceDraft?.timezone || ""} onChange={(e) => setPreferenceDraft((v) => ({...v,timezone:e.target.value}))}/></label>
          <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={preferenceDraft?.reminders_enabled ?? true} onChange={(e) => setPreferenceDraft((v) => ({...v,reminders_enabled:e.target.checked}))}/>Enable in-app due reminders</label>
          <label className="text-xs text-slate-600">Quiet hours start<input className={field+" mt-1"} type="time" value={preferenceDraft?.quiet_hours_start || "22:00"} onChange={(e) => setPreferenceDraft((v) => ({...v,quiet_hours_start:e.target.value}))}/></label>
          <label className="text-xs text-slate-600">Quiet hours end<input className={field+" mt-1"} type="time" value={preferenceDraft?.quiet_hours_end || "08:00"} onChange={(e) => setPreferenceDraft((v) => ({...v,quiet_hours_end:e.target.value}))}/></label>
          <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={preferenceDraft?.escalation_enabled ?? false} onChange={(e) => setPreferenceDraft((v) => ({...v,escalation_enabled:e.target.checked}))}/>Enable overdue task escalation</label>
          <label className="text-xs text-slate-600">Escalate after hours<input className={field+" mt-1"} type="number" min="1" max="720" value={preferenceDraft?.escalation_after_hours || 24} onChange={(e) => setPreferenceDraft((v) => ({...v,escalation_after_hours:Number(e.target.value)}))}/></label>
          <button className={primary+" sm:col-span-2"} disabled={busy}>Save preferences</button>
        </form>
      </section>
      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <h2 className="font-semibold">In-app reminders and escalation alerts</h2>
        <div className="mt-3 space-y-2">{notifications.map((item) => <article key={item.id} className="flex flex-wrap items-start justify-between gap-2 border-t py-3"><div><p className="text-sm font-semibold">{item.title}</p><p className="text-xs text-slate-500">{item.message} · {new Date(item.available_at).toLocaleString()}</p></div>{!item.read_at && <button className={secondary} disabled={busy} onClick={() => run(() => invoke({action:"automation.notification.read",notificationId:item.id}),"Notification marked read.")}>Mark read</button>}</article>)}{!notifications.length && <p className="py-2 text-xs text-slate-500">No reminders or escalations available.</p>}</div>
      </section>
      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <h2 className="font-semibold">Automation execution and failure log</h2>
        <div className="mt-3 space-y-2">{runs.slice(0,30).map((item) => <article key={item.id} className="flex flex-wrap justify-between gap-2 border-t py-2"><p className="text-xs text-slate-600">{item.status} · attempt {item.attempt_no} · {new Date(item.started_at).toLocaleString()}</p>{item.error_code && <span className="text-xs text-amber-700">{item.error_code}</span>}</article>)}</div>
        <h3 className="mt-4 text-sm font-semibold">Retry queue / dead letters</h3>
        <div className="mt-2 space-y-2">{failedEvents.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2"><div><p className="text-xs font-semibold">{item.event_type} · {item.processing_status} · {item.attempt_count} attempts</p><p className="text-xs text-slate-500">{item.processing_error_code || "Pending retry"}</p></div>{item.processing_status === "dead_letter" && <button className={secondary} disabled={busy} onClick={() => run(() => invoke({action:"automation.replay",eventId:item.id}),"Event queued for retry.")}>Replay</button>}</article>)}</div>
      </section>
      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <h2 className="font-semibold">Automation review tasks</h2>
        <div className="mt-3 space-y-2">{tasks.map((task) => <article key={task.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-3">
          <div><p className="text-sm font-semibold">{task.title}</p><p className="text-xs text-slate-500">{task.status} {task.due_at ? "· Due "+new Date(task.due_at).toLocaleString() : ""} {task.escalated_at ? "· Escalated" : ""}</p>{task.description && <p className="mt-1 text-xs text-slate-600">{task.description}</p>}{task.approval_review && <p className="mt-1 text-xs text-slate-600">{task.approval_review.ok
            ? `Approval requested · ${task.approval_review.request_id}` : `Approval could not be requested · ${String(task.approval_review.reason || "Review the approval policy").replaceAll("_", " ")}`}</p>}</div>
          {task.status === "open" && <button className={secondary} disabled={busy} onClick={() => run(() => invoke({ action: "automation.task_status", taskId: task.id, status: "completed" }), "Task marked complete.")}><CheckCircle2 className="mr-1 inline h-3.5 w-3.5"/>Complete</button>}
        </article>) }{!tasks.length && <p className="py-3 text-xs text-slate-500">No automation tasks yet.</p>}</div>
      </section>
      <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Rules are processed by the scheduled Postgres worker. Task creation and run history are idempotent; external messages and financial writes are intentionally excluded.</p>
    </div>}

    {section === "document-vault" && <section className="rounded-2xl border bg-white p-4 sm:p-5">
      <div className="flex items-center gap-2"><FileLock2 className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Private document vault</h2></div>
      {user?.role==="admin" && vaultBytes!=null && <p className="mt-2 text-sm tabular-nums">Stored documents and private chat files · {Number(vaultBytes).toLocaleString()} bytes</p>}
      <p className="mt-1 text-xs text-slate-500">Files are stored in a private bucket. Documents support workspace/customer/supplier/entity/branch scope metadata and immutable version lineage. Malware scanning is not configured yet, so the vault labels that state transparently.</p>
      <form onSubmit={uploadDocument} className="mt-4 grid gap-2 sm:grid-cols-3">
        <input className={field+" sm:col-span-2"} type="file" accept="application/pdf,image/jpeg,image/png,image/webp,text/csv" onChange={(e) => setFile(e.target.files?.[0] || null)}/>
        <select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>{["general","invoice","quotation","purchase","expense","tax","contract","other"].map((value) => <option key={value}>{value}</option>)}</select>
        <select className={field} value={scopeType} onChange={(e) => { setScopeType(e.target.value); setScopeId(""); }}>
          <option value="workspace">Workspace scope</option><option value="customer">Customer scope</option><option value="supplier">Supplier scope</option><option value="entity">Business entity scope</option><option value="branch">Branch scope</option>
        </select>
        {scopeType !== "workspace" && <input className={field} value={scopeId} onChange={(e) => setScopeId(e.target.value)} placeholder={scopeType+" record ID"} required />}
        <select className={field+" sm:col-span-2"} value={versionOfDocumentId} onChange={(e) => setVersionOfDocumentId(e.target.value)}>
          <option value="">Create a new document</option>{documents.map((item) => <option key={item.id} value={item.id}>New version of {item.file_name} · v{item.version_number || 1}</option>)}
        </select>
        <label className="text-xs text-slate-600 sm:col-span-3">Retention until (optional)
          <input className={field+" mt-1"} type="date" min={localDateInputValue()} value={retentionUntil} onChange={(e) => setRetentionUntil(e.target.value)} aria-label="Document retention end date" required={["tax","invoice","purchase"].includes(category)}/>
        </label>
        <button className={primary+" sm:col-span-3"} disabled={busy || !file || (scopeType !== "workspace" && !scopeId.trim())}><UploadCloud className="mr-1 inline h-3.5 w-3.5"/>Upload to private vault</button>
      </form>
      <div className="mt-4"><label className="text-xs text-slate-600">Legal hold reason (required when enabling)<input className={field+" mt-1"} value={legalHoldReason} onChange={(e)=>setLegalHoldReason(e.target.value)} placeholder="Preservation or dispute reference"/></label></div>
      {["admin","manager"].includes(user?.role)&&cleanupPending.length>0&&<div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-amber-900">Private storage cleanup pending</p><p className="text-xs text-amber-800">{cleanupPending.length} file(s) need a retry. Their document records are already removed and the files remain private.</p></div><button className={secondary} disabled={busy} onClick={retryStorageCleanup}>Retry cleanup</button></div>
      </div>}
      <div className="mt-4 space-y-2">{documents.map((document) => <article key={document.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-3">
        <div className="min-w-0"><p className="break-all text-sm font-semibold">{document.file_name}</p><p className="text-xs text-slate-500">{document.category} · {(document.size_bytes/1024).toFixed(1)} KB · {new Date(document.created_at).toLocaleDateString()} · {document.scope_type || "workspace"}{document.scope_id ? ": "+document.scope_id : ""} · v{document.version_number || 1} · scan: {document.malware_scan_status || "not_available"} · {document.retention_until ? "Retain until "+new Date(document.retention_until+"T00:00:00").toLocaleDateString() : "No retention date set"}{document.legal_hold ? " · LEGAL HOLD: "+document.legal_hold_reason : ""}{document.archived_at ? " · Archived "+new Date(document.archived_at).toLocaleDateString() : ""}</p></div>
        <div className="flex flex-wrap gap-2"><button className={secondary} disabled={busy || ["infected","pending","error"].includes(document.malware_scan_status)} onClick={() => downloadDocument(document.id)}>Open</button>{["admin","manager"].includes(user?.role) && <>{document.scope_type === "supplier" && (!document.archived_at || document.supplier_portal_shared) && <button className={secondary} disabled={busy} onClick={() => setSupplierShare(document)}>{document.supplier_portal_shared ? "Remove supplier access" : "Share with supplier"}</button>}<button className={secondary} disabled={busy} onClick={() => setDocumentHold(document,!document.legal_hold)}>{document.legal_hold?"Release hold":"Set hold"}</button><button className={secondary} disabled={busy} onClick={() => removeDocument(document.id)} aria-label={"Delete "+document.file_name}><Trash2 className="h-3.5 w-3.5"/></button></>}</div>
      </article>)}{!documents.length && <p className="py-3 text-xs text-slate-500">No documents stored yet.</p>}</div>
    </section>}
  </div>;
}


export function LeadApprovalQueue({ workspaceId, role, userId }) {
  const [rows, setRows] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async (taskId, decision) => {
    if (busy || !workspaceId) return;
    setBusy(true);
    setRows(null);
    setMessage("");
    try {
      if (taskId) {
        const { data, error } = await supabase.rpc("main_workspace_decide_automation_lead_proposal", {
          p_workspace_id: workspaceId, p_task_id: taskId, p_decision: decision,
        });
        if (error || !data?.ok) throw new Error(error?.message || data?.reason);
        setMessage(data.status === "stale" ? "Proposal expired or its lead, rule, stage or access changed." : "Decision saved.");
      }
      const { data, error } = await supabase.rpc("main_workspace_list_automation_lead_proposals", { p_workspace_id: workspaceId });
      if (error || !data?.ok) throw new Error(error?.message || data?.reason);
      if (!Array.isArray(data.proposals)) throw new Error("Unable to load the review queue. Please try again.");
      setRows(data.proposals);
    } catch (error) {
      setMessage(error?.message?.replaceAll("_", " ") || "Unable to update the review queue. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return <section className="space-y-2 rounded-2xl border bg-white p-4 sm:p-5">
    <h2 className="font-semibold">Lead qualification approvals</h2>
    <button className={secondary} disabled={busy || !workspaceId} onClick={() => load()}>Load review queue</button>
    {message && <p role="status" className="text-xs">{message}</p>}
    {busy && <p role="status" className="text-sm text-slate-600">Updating review queue…</p>}
    {!busy && rows?.length === 0 && <p role="status" className="text-sm text-slate-600">No lead proposals to review.</p>}
    {rows?.map(proposal => <div key={proposal.task_id} className="flex flex-wrap items-center gap-2 border-t py-2 text-xs">
      <strong>{proposal.lead_name || "Removed lead"}</strong><span>{proposal.status}</span>
      {proposal.status === "pending" && role === "admin" && proposal.requested_by !== userId &&
        <><button className={secondary} disabled={busy} onClick={() => load(proposal.task_id, "approve")}>Approve qualification</button>
          <button className={secondary} disabled={busy} onClick={() => load(proposal.task_id, "reject")}>Reject</button></>}
    </div>)}
  </section>;
}
