import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { CheckCircle2, CircleAlert, Clock3, Link2, LockKeyhole, RefreshCw, Unplug } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary = "rounded-lg bg-violet-700 px-4 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

const CATALOG = [
  { key:"brevo", name:"Brevo", category:"Email", description:"Transactional email and sender account verification.", fields:[["api_key","Brevo API key"]], ready:true },
  { key:"resend", name:"Resend", category:"Email", description:"Transactional email domain and API account verification.", fields:[["api_key","Resend API key"]], ready:true },
  { key:"whatsapp_cloud", name:"WhatsApp Cloud", category:"Messaging", description:"Meta business messaging. Existing send workflow remains separate; per-workspace credential setup is being added.", note:"Existing Plivex messaging workflow" },
  { key:"shopify", name:"Shopify", category:"Commerce", description:"Verify a Shopify store using a read-only Admin API query.", fields:[["shop_domain","Store domain (example.myshopify.com)"],["access_token","Shopify Admin API access token"]], ready:true },
  { key:"cashfree", name:"Cashfree", category:"Payments", description:"Merchant payment gateway connection and sandbox verification.", note:"Provider adapter pending" },
  { key:"phonepe", name:"PhonePe", category:"Payments", description:"Merchant payment gateway connection and sandbox verification.", note:"Provider adapter pending" },
  { key:"razorpay", name:"Razorpay", category:"Payments", description:"Merchant payment gateway connection and sandbox verification.", note:"Provider adapter pending" },
  { key:"stripe", name:"Stripe", category:"Payments", description:"Verify a Stripe account with a read-only account request.", fields:[["secret_key","Stripe secret key"]], ready:true },
  { key:"paddle", name:"Paddle", category:"Subscriptions", description:"Verify a Paddle seller API key with a read-only product-list request.", fields:[["api_key","Paddle API key"]], ready:true },
  { key:"google_drive", name:"Google Drive", category:"Storage", description:"OAuth connection for approved document import and export.", note:"OAuth flow pending" },
  { key:"microsoft_365", name:"Microsoft 365", category:"Storage", description:"Microsoft Graph OAuth connection for OneDrive and SharePoint.", note:"OAuth flow pending" },
  { key:"zoho_books", name:"Zoho Books", category:"Accounting", description:"OAuth connection for accounting import and reconciliation.", note:"OAuth flow pending" },
  { key:"tally", name:"Tally", category:"Accounting", description:"Secure Tally connector and controlled accounting import.", note:"Connector pending" },
  { key:"quickbooks", name:"QuickBooks", category:"Accounting", description:"OAuth connection for QuickBooks accounting data.", note:"OAuth flow pending" },
  { key:"xero", name:"Xero", category:"Accounting", description:"OAuth connection for Xero accounting data.", note:"OAuth flow pending" },
  { key:"slack", name:"Slack", category:"Messaging", description:"OAuth connection for workspace alerts and approved notifications.", note:"OAuth flow pending" },
  { key:"custom_webhook", name:"Custom webhooks", category:"Developer", description:"Signed inbound and outbound workspace event delivery.", note:"Webhook subscription flow pending" },
  { key:"public_api", name:"Plivex Public API", category:"Developer", description:"Scoped API and MCP access. Manage API keys in the Public API & MCP tool.", note:"Available in Public API & MCP" },
];

const STATUS = {
  connected:{label:"Connection verified",tone:"text-emerald-700 bg-emerald-50 border-emerald-200",Icon:CheckCircle2},
  pending:{label:"Saved · test pending",tone:"text-amber-700 bg-amber-50 border-amber-200",Icon:Clock3},
  error:{label:"Connection error",tone:"text-red-700 bg-red-50 border-red-200",Icon:CircleAlert},
  disabled:{label:"Disconnected",tone:"text-slate-600 bg-slate-50 border-slate-200",Icon:Unplug},
  not_connected:{label:"Not connected",tone:"text-slate-600 bg-slate-50 border-slate-200",Icon:Clock3},
};

export default function IntegrationSetupCenter() {
  const { user } = useAuth();
  const isOwner = user?.role === "admin" || user?.global_role === "owner";
  const [integrations,setIntegrations] = useState([]);
  const [selected,setSelected] = useState("brevo");
  const [credentials,setCredentials] = useState({});
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [filter,setFilter] = useState("All");

  const invoke = useCallback(async (body) => {
    const {data,error:invokeError} = await supabase.functions.invoke("workspace-integrations",{body});
    if(invokeError) {
      let message = invokeError.message || "Integration request failed.";
      try { message = (await invokeError.context.clone().json()).error || message; } catch { /* keep SDK message */ }
      throw new Error(message);
    }
    if(data?.ok === false) throw new Error(data.error || "Integration request failed.");
    return data;
  },[]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke({action:"list"});
      setIntegrations(result.integrations || []);
      setError("");
    } catch (caught) {
      setError(caught.message || "Could not load integration status.");
    } finally {
      setLoading(false);
    }
  },[invoke]);

  useEffect(()=>{refresh();},[refresh]);

  const byProvider = useMemo(()=>new Map(integrations.map(item=>[item.provider_key,item])),[integrations]);
  const categories = ["All",...new Set(CATALOG.map(item=>item.category))];
  const visible = CATALOG.filter(item=>filter==="All" || item.category===filter);
  const selectedProvider = CATALOG.find(item=>item.key===selected) || CATALOG[0];
  const selectedConnection = byProvider.get(selectedProvider.key);
  const currentStatus = STATUS[selectedConnection?.status || "not_connected"] || STATUS.not_connected;

  const run = async (action,success) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await action();
      if(success) setNotice(success);
      await refresh();
      return result;
    } catch(caught) {
      await refresh();
      setError(caught.message || "The integration operation failed.");
      return null;
    } finally { setBusy(false); }
  };

  const saveCredentials = (event) => {
    event.preventDefault();
    if(!selectedProvider.ready) return;
    return run(async()=>{
      const payload = Object.fromEntries(selectedProvider.fields.map(([key])=>[key,credentials[key] || ""]));
      await invoke({action:"save_credentials",providerKey:selectedProvider.key,credentials:payload});
      setCredentials({});
    },"Credentials stored in encrypted Supabase Vault. Run a connection test to verify access.");
  };

  const testConnection = () => run(async()=>{
    const result = await invoke({action:"test_connection",providerKey:selectedProvider.key});
    if(!result.ok) throw new Error(result.error || "Provider connection could not be verified.");
    return result;
  },"Provider connection verified successfully.");

  const disconnect = () => {
    if(!window.confirm("Disconnect this provider and delete its stored Vault credential?")) return;
    return run(()=>invoke({action:"disconnect",providerKey:selectedProvider.key}),"Provider disconnected and stored credential deleted.");
  };

  return <div className="space-y-4">
    <section className="rounded-2xl border border-violet-100 bg-gradient-to-br from-white to-violet-50/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><Link2 className="h-5 w-5"/></span><div><h2 className="font-semibold text-slate-950">Integration Setup Centre</h2><p className="text-xs text-slate-600">Connect approved services to this Main Workspace.</p></div></div>
        <button type="button" className={secondary} disabled={loading||busy} onClick={refresh}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button>
      </div>
      <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-100 bg-white/80 p-3 text-xs leading-5 text-slate-600"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"/><span>Provider credentials are sent directly to the authenticated server and stored encrypted in Supabase Vault. They are never saved in browser storage, connection metadata, or GitHub.</span></div>
    </section>

    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

    <div className="flex flex-wrap gap-2">{categories.map(category=><button key={category} type="button" onClick={()=>setFilter(category)} className={"rounded-full border px-3 py-1.5 text-xs font-semibold "+(filter===category?"border-violet-700 bg-violet-700 text-white":"border-slate-200 bg-white text-slate-600")}>{category}</button>)}</div>

    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <section className="space-y-2">
        {visible.map(provider=>{
          const connection=byProvider.get(provider.key);
          const state=STATUS[connection?.status || "not_connected"] || STATUS.not_connected;
          const Icon=state.Icon;
          return <button key={provider.key} type="button" onClick={()=>{setSelected(provider.key);setCredentials({});setError("");setNotice("");}} className={"w-full rounded-xl border p-3 text-left transition-colors "+(selected===provider.key?"border-violet-300 bg-violet-50/70":"border-slate-200 bg-white hover:border-slate-300")}>
            <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-900">{provider.name}</span><span className={"inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold "+state.tone}><Icon className="h-3 w-3"/>{state.label}</span></div>
            <p className="mt-1 text-[11px] text-slate-500">{provider.category}</p>
            {connection?.last_success_at && <p className="mt-1 text-[10px] text-emerald-700">Last verified {new Date(connection.last_success_at).toLocaleString()}</p>}
          </button>;
        })}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-wider text-violet-700">{selectedProvider.category}</p><h3 className="mt-1 text-lg font-bold text-slate-950">{selectedProvider.name}</h3></div><span className={"rounded-full border px-2.5 py-1 text-[10px] font-semibold "+currentStatus.tone}>{currentStatus.label}</span></div>
        <p className="mt-2 text-xs leading-5 text-slate-600">{selectedProvider.description}</p>
        {selectedConnection?.last_error_code && <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">Last check: {selectedConnection.last_error_code}</p>}
        {selectedConnection?.credential_expires_at && <p className="mt-2 text-xs text-slate-500">Credential expires: {new Date(selectedConnection.credential_expires_at).toLocaleString()}</p>}
        {selectedProvider.ready && isOwner ? <>
          <form onSubmit={saveCredentials} className="mt-4 space-y-3">
            {selectedProvider.fields.map(([key,label])=><label key={key} className="block text-xs font-semibold text-slate-700">{label}<input className={field+" mt-1"} type="password" autoComplete="new-password" value={credentials[key] || ""} onChange={event=>setCredentials(current=>({...current,[key]:event.target.value}))} required maxLength={4096}/></label>)}
            <button className={primary+" w-full"} disabled={busy}>{busy?"Saving…":"Save credentials securely"}</button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={busy||!selectedConnection?.has_credentials} onClick={testConnection}>Test connection</button>
            {selectedConnection?.has_credentials && <button type="button" className={secondary} disabled={busy} onClick={disconnect}>Disconnect</button>}
          </div>
          <p className="mt-3 text-[11px] leading-5 text-slate-500">A successful test confirms API access only. It does not claim that live payments, email delivery, or two-way data sync have been enabled.</p>
        </> : <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3"><p className="text-sm font-semibold text-slate-800">{selectedProvider.note || "Provider setup is not available yet."}</p><p className="mt-1 text-xs leading-5 text-slate-600">{isOwner?"This connector will be enabled after its provider-specific OAuth, webhook, or sandbox adapter and verification tests are complete.":"Only the Main Workspace owner can configure external provider connections."}</p></div>}
        {selectedConnection?.safe_metadata?.shop_domain && <p className="mt-3 text-xs text-slate-500">Store: {selectedConnection.safe_metadata.shop_domain}</p>}
      </section>
    </div>
    {loading && <p className="text-center text-xs text-slate-500">Loading connection status…</p>}
  </div>;
}
