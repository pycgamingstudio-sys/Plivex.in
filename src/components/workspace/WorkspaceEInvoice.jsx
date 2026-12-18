import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { FileCheck2,RefreshCw,Plus } from "lucide-react";
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
export default function WorkspaceEInvoice({workspaceId,role}){
 const [providers,setProviders]=useState([]);const [records,setRecords]=useState([]);
 const [form,setForm]=useState({country:"IN",network:"national",provider:"",environment:"sandbox",endpoint:"https://",secretRef:"",active:true});
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");const [webhook,setWebhook]=useState(null);
 const canView=["admin","manager","accountant"].includes(role);const canManage=role==="admin";
 const load=useCallback(async()=>{if(!workspaceId||!canView)return;const [p,r]=await Promise.all([
  canManage?supabase.rpc("main_workspace_list_einvoice_provider_configs",{p_workspace_id:workspaceId}):Promise.resolve({data:{ok:true,providers:[]}}),
  supabase.rpc("main_workspace_list_einvoice_records",{p_workspace_id:workspaceId})
 ]);if(p.error)throw p.error;if(r.error)throw r.error;if(!p.data?.ok||!r.data?.ok)throw new Error(p.data?.reason||r.data?.reason||"E-invoicing records unavailable.");setProviders(p.data.providers||[]);setRecords(r.data.records||[]);},[workspaceId,canView,canManage]);
 useEffect(()=>{load().catch(e=>setError(e.message));},[load]);
 const createWebhook=async()=>{
  setBusy(true);setError("");setNotice("");
  try{
   const {data:authData,error:authError}=await supabase.auth.getUser();if(authError||!authData?.user?.id)throw new Error("Sign in again before creating an e-invoice webhook.");
   const {data:result,error:rpcError}=await supabase.rpc("main_workspace_create_webhook_subscription",{p_workspace_id:workspaceId,p_user_id:authData.user.id,p_provider_key:"custom",p_label:"E-invoice provider results",p_event_types:["einvoice.provider_result"]});
   if(rpcError)throw rpcError;if(!result?.ok||!result.secret)throw new Error(result?.error||"E-invoice webhook could not be created.");
   setWebhook({subscriptionId:result.subscription_id,secret:result.secret,endpoint:import.meta.env.VITE_SUPABASE_URL+"/functions/v1/einvoice-webhook"});
   setNotice("E-invoice callback created. Copy the signing secret now; it is shown only once.");
  }catch(e){setError(e.message||"E-invoice webhook could not be created.");}finally{setBusy(false);}
 };
 const copyWebhook=async()=>{if(!webhook)return;try{await navigator.clipboard.writeText(JSON.stringify(webhook,null,2));setNotice("E-invoice webhook setup copied.");}catch{setError("Clipboard unavailable. Copy the displayed details manually.");}};
 const save=async e=>{e.preventDefault();setBusy(true);setError("");setNotice("");try{const {data,error:rpcError}=await supabase.rpc("main_workspace_set_einvoice_provider_config",{p_workspace_id:workspaceId,p_country_code:form.country.toUpperCase(),p_network_code:form.network,p_provider_code:form.provider,p_environment:form.environment,p_endpoint_url:form.endpoint,p_credential_secret_reference:form.secretRef,p_is_active:form.active});if(rpcError)throw rpcError;if(!data?.ok)throw new Error(data?.reason||"Provider configuration could not be saved.");setNotice("Provider configuration reference saved. No provider submission has been performed.");setForm(v=>({...v,provider:"",secretRef:""}));await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 if(!canView)return null;
 return <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5"><div className="flex items-center gap-2"><FileCheck2 className="h-5 w-5"/><h2 className="font-semibold">Global e-invoicing</h2></div>
  <p className="text-xs text-slate-500">Configure country/network provider references and inspect e-invoice status history. Provider credentials remain in your secret manager; this screen stores only a secret reference. Live provider adapters and submission dispatch are not connected yet.</p>
  {canManage&&<div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Signed provider result callback</h3><p className="mt-1 text-xs text-slate-500">Create a one-time HMAC secret for normalized provider acknowledgements, rejections and failures.</p></div><button type="button" disabled={busy} onClick={createWebhook} className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold">Enable signed callback</button></div>{webhook&&<div className="mt-3 space-y-2 text-xs"><p className="break-all"><strong>Endpoint:</strong> {webhook.endpoint}</p><p className="break-all"><strong>Subscription:</strong> {webhook.subscriptionId}</p><p className="break-all"><strong>One-time secret:</strong> {webhook.secret}</p><button type="button" className="rounded-lg border bg-white px-3 py-2 text-xs" onClick={copyWebhook}>Copy setup details</button><button type="button" className="ml-2 rounded-lg border bg-white px-3 py-2 text-xs" onClick={()=>setWebhook(null)}>Hide secret</button></div>}</div>}
  {canManage&&<form onSubmit={save} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2"><h3 className="text-sm font-semibold sm:col-span-2">Provider connection reference</h3>
   <input className={field} required minLength={2} maxLength={2} pattern="[A-Za-z]{2}" aria-label="Country code" placeholder="Country code (IN)" value={form.country} onChange={e=>setForm(v=>({...v,country:e.target.value}))}/>
   <select className={field} value={form.network} onChange={e=>setForm(v=>({...v,network:e.target.value}))}><option value="national">National network</option><option value="peppol">Peppol</option><option value="gsp">GST Suvidha Provider</option><option value="custom">Custom adapter</option></select>
   <input className={field} required minLength={2} maxLength={80} placeholder="Provider code" value={form.provider} onChange={e=>setForm(v=>({...v,provider:e.target.value}))}/>
   <select className={field} value={form.environment} onChange={e=>setForm(v=>({...v,environment:e.target.value}))}><option value="sandbox">Sandbox</option><option value="production">Production</option></select>
   <input className={field+" sm:col-span-2"} required type="url" pattern="https://.*" placeholder="HTTPS provider endpoint" value={form.endpoint} onChange={e=>setForm(v=>({...v,endpoint:e.target.value}))}/>
   <input className={field+" sm:col-span-2"} required minLength={3} maxLength={160} placeholder="Secret manager reference (not the secret value)" value={form.secretRef} onChange={e=>setForm(v=>({...v,secretRef:e.target.value}))}/>
   <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.active} onChange={e=>setForm(v=>({...v,active:e.target.checked}))}/>Active reference</label>
   <button disabled={busy} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"><Plus className="mr-1 inline h-3.5 w-3.5"/>Save provider reference</button>
  </form>}
  {canManage&&<div><h3 className="mb-2 text-sm font-semibold">Configured providers</h3><div className="space-y-2">{providers.map(p=><article key={p.id} className="rounded-lg border p-3 text-xs"><strong>{p.country_code} · {p.provider_code}</strong><p className="mt-1 text-slate-500">{p.network_code} · {p.environment} · {p.is_active?"Active":"Inactive"} · secret ref: {p.credential_secret_reference}</p><p className="break-all text-slate-500">{p.endpoint_url}</p></article>)}</div></div>}
  <div><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">E-invoice submission records</h3><button type="button" className="rounded-lg border px-3 py-2 text-xs" onClick={()=>load().catch(e=>setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="text-slate-500"><tr><th className="pb-2">Invoice</th><th>Status</th><th>Country</th><th>Network</th><th>Attempts</th><th>Last update</th></tr></thead><tbody>{records.map(r=><tr key={r.id} className="border-t"><td className="py-2">{r.invoice_number||r.id}</td><td>{r.status}</td><td>{r.country_code||"—"}</td><td>{r.network_code||"—"}</td><td>{r.submission_attempts||0}</td><td>{r.submitted_at?new Date(r.submitted_at).toLocaleString():"—"}</td></tr>)}</tbody></table>{!records.length&&<p className="py-3 text-xs text-slate-500">No e-invoice submission records found.</p>}</div></div>
  {(error||notice)&&<p role={error?"alert":"status"} className={"rounded-lg p-3 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section>;
}
