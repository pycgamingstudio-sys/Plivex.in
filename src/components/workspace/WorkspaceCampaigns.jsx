import PageShell from "@/components/PageShell";
import { ErrorState } from "@/components/ui/workspace";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { Button } from "@/components/ui/button";

const field = "block w-full rounded-lg border p-2";
const section = "space-y-3 rounded-xl border bg-white p-4";
const sources = [
  ["audiences","id,name"],["templates","id,name"],["campaigns","id,name,status,schedule_at"],
];
export function CampaignCard({ home = false, onRetry } = {}) {
  const {user}=useAuth();
  const [result,setResult]=useState(null);
  useEffect(()=>{let live=true;
    if(user?.workspace_id) supabase.from("workspace_marketing_campaigns").select("id,name").eq("workspace_id",user.workspace_id)
      .eq("status","awaiting_approval").order("schedule_at").limit(5).then(r=>{if(live)setResult(r);});
    return ()=>{live=false;};
  },[user?.workspace_id]);
  if (result?.error && home) return null;
  if (result?.error && onRetry) return <ErrorState message="Could not load this summary." onRetry={onRetry} />;
  return <section className={section}><h2 className="font-semibold">Marketing campaigns</h2>
    {!result?<p>Checking campaigns…</p>:result.error?<p>Campaigns unavailable.</p>:result.data?.length?
      result.data.map(c=><p key={c.id}><Link to={"/workspace/campaigns?campaign="+c.id}>{c.name} · waiting for approval</Link></p>):<p>No campaigns awaiting approval.</p>}
    <Link to="/workspace/campaigns" className="text-violet-700 underline">Open campaigns</Link></section>;
}
export default function WorkspaceCampaigns(){
  const {user}=useAuth(), ws=user?.workspace_id;
  const [params,setParams]=useSearchParams(), selected=params.get("campaign");
  const [data,setData]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [reload,refresh]=useState(0),[preview,setPreview]=useState(null),[notice,setNotice]=useState("");
  const [results,setResults]=useState(null);
  const keys=useRef(new Map());
  useEffect(()=>{let live=true;if(!ws)return;
    const requests=sources.map(([name,cols])=>supabase.from("workspace_marketing_"+name).select(cols).eq("workspace_id",ws).order("created_at",{ascending:false}).limit(200));
    requests.push(supabase.from("clients").select("id,name").eq("workspace_id",ws).order("name").limit(500));
    Promise.all(requests).then(rows=>{if(!live)return;if(rows.some(r=>r.error))setError("Could not load marketing records.");
      setData(Object.fromEntries([...sources.map(s=>s[0]),"customers"].map((key,i)=>[key,rows[i].data||[]])));});
    return ()=>{live=false;};
  },[ws,reload]);
  const run=async(cmd,values)=>{
    const fingerprint=JSON.stringify([ws,cmd,values]);
    if(!keys.current.has(fingerprint))keys.current.set(fingerprint,crypto.randomUUID());
    setBusy(true);setError("");setNotice("");
    try{
      if(cmd==="request"){
        const {data:readiness,error:readinessError}=await supabase.functions.invoke("workspace-platform",{body:{action:"marketing.readiness",campaignId:values.campaign}});
        if(readinessError || !readiness?.ready)throw new Error(readiness?.blockers?.join(" ") || "Provider readiness could not be verified. Keep this campaign in Draft and retry after setup.");
      }
      const {data:r,error:problem}=await supabase.rpc("main_workspace_campaign_command",{w:ws,cmd,k:keys.current.get(fingerprint),v:values});
      if(problem || !r?.ok)throw new Error(problem?.message || "Could not save.");
      keys.current.delete(fingerprint);
      if(cmd==="preview")setPreview(r);
      else {if(cmd==="draft")setParams({campaign:r.id});refresh(x=>x+1);setNotice(cmd==="queue"?"Approved campaign queued. Delivery is pending.":"Saved.");}
    }catch(issue){setError(issue.message);}finally{setBusy(false);}
  };
  const submit=cmd=>e=>{e.preventDefault();const values=Object.fromEntries(new FormData(e.currentTarget));
    if(cmd==="draft")values.schedule=new Date(values.schedule).toISOString();
    if(cmd==="consent")values.granted=values.granted==="yes";
    run(cmd,values);};
  const options=(list)=>list.map(r=><option key={r.id} value={r.id}>{r.name}</option>);
  const channel=<label>Channel<select name="channel" className={field}><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="sms" disabled>SMS — provider not connected</option></select></label>;
  const current=data?.campaigns.find(r=>r.id===selected);
  return <PageShell title="Campaigns" subtitle="Manage customer audiences, consent and campaign drafts." group="customers">
    {error && <p role="alert">{error} <button onClick={()=>refresh(x=>x+1)}>Retry</button></p>}
    {notice && <p role="status">{notice}</p>}{!data?<p>Loading campaigns…</p>:<>
      <details className={section}><summary>Customer consent</summary><form onSubmit={submit("consent")}><label>Customer<select name="customer" required className={field}>{options(data.customers)}</select></label>{channel}
        <label>Permission<select name="granted" className={field}><option value="no">Unsubscribe</option><option value="yes">Consent recorded</option></select></label>
        <label>Evidence<input name="evidence" required minLength={3} className={field}/></label><Button disabled={busy}>Save consent</Button></form></details>
      <details className={section}><summary>Create audience</summary><form onSubmit={submit("audience")}>
        <label>Audience name<input name="name" required className={field}/></label><label>Company filter<input name="company" className={field} placeholder="All consenting customers"/></label><Button disabled={busy}>Save audience</Button></form></details>
      <details className={section}><summary>Create message template</summary><form onSubmit={submit("template")}>
        <label>Template name<input name="name" required className={field}/></label>{channel}<label>Subject<input name="subject" required className={field}/></label>
        <label>Message<textarea name="body" required maxLength={8000} className={field}/></label><label>WhatsApp provider template name<input name="provider_template" className={field}/></label><Button disabled={busy}>Save template</Button></form></details>
      <form className={section} onSubmit={submit("draft")}><h2>New campaign</h2><label>Campaign name<input name="name" required className={field}/></label>
        <label>Audience<select name="audience" required className={field}>{options(data.audiences)}</select></label><label>Template<select name="template" required className={field}>{options(data.templates)}</select></label>
        <label>Scheduled time<input name="schedule" type="datetime-local" required className={field}/></label><Button disabled={busy}>Save draft</Button></form>
      {!data.campaigns.length?<p>No campaigns yet.</p>:data.campaigns.map(c=><p key={c.id}><button className="text-violet-700 underline" onClick={()=>{setPreview(null);setParams({campaign:c.id});}}>{c.name}</button> · {c.status}</p>)}
      {current && <section className={section}><h2>{current.name}</h2><Button disabled={busy} onClick={()=>run("preview",{campaign:selected})}>Preview audience and message</Button>
        <Button disabled={busy} onClick={async()=>{const r=await supabase.rpc("main_workspace_campaign_result",{w:ws,p_campaign:selected});if(r.error)setError("Could not load results.");else setResults({...r.data,id:selected});}}>View campaign results</Button>
        {["queued","finished"].includes(current.status) && <details><summary>Attribute an issued invoice</summary><form onSubmit={submit("attribute")}>
          <label>Sent message ID<input name="message" required className={field}/></label><label>Invoice ID<input name="invoice" required className={field}/></label><Button disabled={busy}>Link invoice</Button></form></details>}
        {results?.id===selected && <div><p>Messages: {Object.entries(results.messages).map(([k,v])=>k+" "+v).join(", ")||"None"}</p><p>Attributed invoice revenue: {Object.entries(results.attributed_revenue).map(([k,v])=>k+" "+v).join(", ")||"None"}</p></div>}
        {preview && <div><p>{preview.count} consenting recipients</p><strong>{preview.subject}</strong><p>{preview.body}</p></div>}
        {current.status==="draft" && <Button disabled={busy} onClick={()=>run("request",{campaign:selected})}>Request send approval</Button>}
        {current.status==="queued" && <Button disabled={busy} onClick={async()=>{setBusy(true);setError("");try{
          const {data:r,error:issue}=await supabase.functions.invoke("workspace-platform",{body:{action:"marketing.dispatch",campaignId:selected}});
          if(issue || !r?.ok)throw new Error("Could not confirm delivery. Check the campaign before retrying.");
          setNotice(r.status);refresh(x=>x+1);
        }catch(e){setError(e.message);}finally{setBusy(false);}}}>Send due messages</Button>}
        {current.status==="awaiting_approval" && <Button disabled={busy} onClick={()=>run("queue",{campaign:selected})}>Queue approved campaign</Button>}</section>}
      <p>Live delivery requires a configured provider and country review.</p>
    </>}</PageShell>;
}
