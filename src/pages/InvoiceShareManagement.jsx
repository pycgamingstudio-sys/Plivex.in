import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { getCurrencyLocale, formatMoney } from "@/lib/currency";
import { Link2, RefreshCw, ShieldCheck, Ban, Eye, Download, AlertCircle } from "lucide-react";
import InvoiceNavigation from "@/components/invoice/InvoiceNavigation";
import PageShell from "@/components/PageShell";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const money=(v,c="INR",locale)=>{try{return formatMoney(v,c,locale||getCurrencyLocale(c))}catch{return String(v??"0")}};
const date=(v,locale="en-IN")=>v?new Date(v).toLocaleDateString(locale,{day:"2-digit",month:"short",year:"numeric"}):"—";

export default function InvoiceShareManagement(){
 const {user}=useAuth();
 const { confirm } = useBrandedDialog();
 const [links,setLinks]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState("");
 const load=useCallback(async()=>{setLoading(true);setError("");try{const {data,error:e}=await supabase.functions.invoke("invoice-share",{body:{action:"list"}});if(e)throw e;if(data?.error)throw new Error(data.error);setLinks(data?.links||[])}catch(e){setError(e.message||"Could not load shared invoices.")}finally{setLoading(false)}},[]);
 useEffect(()=>{load()},[load]);
 const revoke=async(id)=>{if(!(await confirm("Revoke this document link? The customer will no longer be able to open it.",{title:"Revoke document link?",confirmLabel:"Revoke link",destructive:true})))return;setBusy(id);try{const {data,error:e}=await supabase.functions.invoke("invoice-share",{body:{action:"revoke",linkId:id}});if(e)throw e;if(data?.error)throw new Error(data.error);await load()}catch(e){setError(e.message||"Could not revoke link.")}finally{setBusy("")}};
 return <PageShell icon={Link2} title="Shared document links" subtitle="Review secure invoice and quotation links, monitor activity, and revoke access when needed." group="sell" action={<button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-semibold"><RefreshCw className={`h-4 w-4 ${loading?"animate-spin":""}`}/>Refresh</button>}><section className="space-y-5">
  <InvoiceNavigation />

  {error&&<div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="h-4 w-4"/>{error}</div>}
  {loading?<div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Loading shared links…</div>:links.length===0?<div className="rounded-xl border bg-card p-8 text-center"><Link2 className="mx-auto h-8 w-8 text-muted-foreground"/><h2 className="mt-3 font-semibold">No shared links yet</h2><p className="mt-1 text-sm text-muted-foreground">Share an invoice or quotation through WhatsApp, email or SMS to track link activity here.</p></div>:<div className="grid gap-3">{links.map((item)=>{const inv=item.quotation||item.invoices||{};const expired=new Date(item.expires_at)<=new Date();const inactive=!!item.revoked_at||expired;let locale=user?.locale_code||"en-IN";if(!user?.locale_code){try{locale=getCurrencyLocale(inv.currency||"INR")}catch{}}return <article key={item.id} className="rounded-xl border bg-card p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><div className="font-semibold">{inv.number||"Invoice"} <span className="font-normal text-muted-foreground">· {inv.client_name||"Customer"}</span></div><div className="mt-1 text-sm text-muted-foreground">{money(inv.total,inv.currency,locale)} · Created {date(item.created_at,locale)}</div><div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5"/>{item.view_count||0} views</span><span className="inline-flex items-center gap-1"><Download className="h-3.5 w-3.5"/>{item.download_count||0} downloads</span><span>Last viewed: {date(item.last_viewed_at,locale)}</span><span>Expires: {date(item.expires_at,locale)}</span></div></div><div className="flex items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${inactive?"bg-slate-100 text-slate-600":"bg-emerald-50 text-emerald-700"}`}>{item.revoked_at?"Revoked":expired?"Expired":"Active"}</span>{!inactive&&<button onClick={()=>revoke(item.id)} disabled={busy===item.id} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50"><Ban className="h-3.5 w-3.5"/>{busy===item.id?"Revoking…":"Revoke"}</button>}</div></div></article>})}</div>}
  <div className="flex items-start gap-2 rounded-lg bg-blue-50 p-3 text-xs text-blue-900"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0"/>Security: customer links store only a hashed token. This page shows link status and activity, not the original secret URL.</div>
 </section></PageShell>
}
