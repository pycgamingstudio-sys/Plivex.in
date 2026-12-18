import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";

export default function WorkspaceEmailReadiness(){
 const {user}=useAuth();
 const [status,setStatus]=useState(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const {data,error:problem}=await supabase.functions.invoke("workspace-email-readiness",{body:{action:"status"}});
   if(problem||!data?.ok)throw new Error(data?.error||problem?.message||"Email integration status could not be loaded.");
   setStatus(data);
  }catch(issue){setError(issue.message||"Email integration status could not be loaded.");}
  finally{setLoading(false);}
 },[]);
 useEffect(()=>{load();},[load]);
 const testSend=async()=>{
  setBusy(true);setError("");setNotice("");
  try{
   const {data,error:problem}=await supabase.functions.invoke("workspace-email-readiness",{body:{action:"test_send"}});
   if(problem||!data?.ok)throw new Error(data?.error||problem?.message||"Test email was not sent.");
   setStatus(data);setNotice("Test email sent to "+(data.recipient||user?.email||"your account email")+".");
  }catch(issue){setError(issue.message||"Test email was not sent.");}
  finally{setBusy(false);}
 };
 return <section className="mt-5 rounded-2xl border bg-card p-4 shadow-sm" aria-label="Email integration readiness">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-bold">Email integration readiness</h2><p className="mt-1 text-xs text-muted-foreground">Workspace invoice reminders use the configured email provider.</p></div><button type="button" className="rounded-lg border px-3 py-2 text-xs font-semibold" disabled={loading||busy} onClick={load}>Refresh status</button></div>
  {loading?<p role="status" className="mt-3 text-xs text-muted-foreground">Checking email configuration…</p>:status?<dl className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
   <div className="rounded-lg bg-secondary/50 p-3"><dt className="text-muted-foreground">Provider</dt><dd className="mt-1 font-semibold">{status.provider||"Not configured"}</dd></div>
   <div className="rounded-lg bg-secondary/50 p-3"><dt className="text-muted-foreground">API key status</dt><dd className="mt-1 font-semibold">{status.apiKeyStatus==="configured"?"Configured":"Missing"}</dd></div>
   <div className="rounded-lg bg-secondary/50 p-3"><dt className="text-muted-foreground">From address</dt><dd className="mt-1 break-all font-semibold">{status.fromAddress||"Not configured"}</dd></div>
  </dl>:null}
  {error&&<p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>}
  {notice&&<p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}
  <div className="mt-3 flex flex-wrap items-center gap-2"><button type="button" className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50" disabled={busy||loading||!status?.ready} onClick={testSend}>{busy?"Sending test…":"Test Send"}</button><span className="text-[11px] text-muted-foreground">Test message goes only to the signed-in account email ({user?.email||"email unavailable"}).</span></div>
 </section>;
}
