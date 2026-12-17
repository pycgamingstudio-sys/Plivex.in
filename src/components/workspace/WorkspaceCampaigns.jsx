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
  ["audiences","id,name,company_filter,created_at"],["templates","id,name,channel,provider_template,provider_approved_at"],["campaigns","id,name,status,schedule_at,audience_id,template_id"],
  ["consents","id,customer_id,channel,destination,granted,evidence,updated_at"],
  ["experiments","id,campaign_id,name,primary_metric,status,created_at"],
  ["variants","id,experiment_id,template_id,variant_key,allocation_percent,created_at"],
  ["automation_rules","id,campaign_id,trigger_type,enabled,created_at"],["automation_events","id,rule_id,event_type,source_entity_id,status,payload,created_at"],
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
  const [audienceSearch,setAudienceSearch]=useState("");
  const [selectedAudience,setSelectedAudience]=useState("");
  const [selectedExperiment,setSelectedExperiment]=useState("");
  const keys=useRef(new Map());
  useEffect(()=>{let live=true;setData(null);setError("");
    if(!ws){setError("Choose an active workspace to manage campaigns.");return ()=>{live=false;};}
    const requests=sources.map(([name,cols])=>supabase.from("workspace_marketing_"+name).select(cols).eq("workspace_id",ws).order("created_at",{ascending:false}).limit(200));
    requests.push(supabase.from("clients").select("id,name,company,email,phone").eq("workspace_id",ws).order("name").limit(500));
    Promise.all(requests).then(rows=>{if(!live)return;
      if(rows.some(r=>r.error)){setData(null);setError("Could not load all marketing records. No partial audience or campaign list is being shown.");return;}
      setData(Object.fromEntries([...sources.map(s=>s[0]),"customers"].map((key,i)=>[key,rows[i].data||[]])));
    }).catch(()=>{if(live){setData(null);setError("Could not load marketing records. Retry to check the workspace connection.");}});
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
      else {if(cmd==="draft")setParams({campaign:r.id});if(cmd==="audience")setSelectedAudience(r.id);if(cmd==="experiment")setSelectedExperiment(r.id);refresh(x=>x+1);setNotice(cmd==="queue"?"Approved campaign queued. Delivery is pending.":"Saved.");}
    }catch(issue){setError(friendlyError(issue.message));}finally{setBusy(false);}
  };
  const submit=cmd=>e=>{e.preventDefault();const values=Object.fromEntries(new FormData(e.currentTarget));
    if(cmd==="draft")values.schedule=new Date(values.schedule).toISOString();
    if(cmd==="consent"){
      values.granted=values.granted==="yes";
      const customer=data?.customers?.find(item=>item.id===values.customer);
      const contact=values.channel==="email"?customer?.email:customer?.phone;
      if(!contact?.trim()){
        setError(values.channel==="email"
          ? "This customer has no email address saved. Add an email to the customer record, then select it again."
          : "This customer has no phone number saved. Add a phone number to the customer record, then select it again.");
        return;
      }
    }
    if(cmd==="experiment")values.campaign=selected;
    if(cmd==="variant")values.experiment=values.experiment || selectedExperiment || data?.experiments?.find(item=>item.campaign_id===selected)?.id;
    if(cmd==="automation_rule")values.campaign=selected;
    if(cmd==="audience" && data?.audiences?.some(item=>item.name.trim().toLowerCase()===String(values.name||"").trim().toLowerCase())){
      setError("An audience with this name already exists in this workspace. Open the saved audience below instead of creating a duplicate.");
      return;
    }
    run(cmd,values);};
  const reviewAutomationEvent=async(id,decision)=>{
    setBusy(true);setError("");setNotice("");
    try{const {data:r,error:issue}=await supabase.rpc("main_workspace_marketing_review_event",{w:ws,p_event:id,p_decision:decision});
      if(issue||!r?.ok)throw new Error(r?.reason||issue?.message||"Could not update the trigger event.");
      refresh(x=>x+1);setNotice(decision==="processed"?"Trigger event marked reviewed. No message was sent.":"Trigger event skipped.");
    }catch(problem){setError(friendlyError(problem.message));}finally{setBusy(false);}
  };
  const options=(list)=>list.map(r=><option key={r.id} value={r.id}>{r.name}</option>);
  const channel=<label>Channel<select name="channel" className={field}><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="sms" disabled>SMS — provider not connected</option></select></label>;
  const visibleAudiences=(data?.audiences||[]).filter(a=>[a.name,a.company_filter].join(" ").toLowerCase().includes(audienceSearch.toLowerCase()));
  const friendlyError=message=>{
    if(message?.includes("audience_name_already_exists"))return "An audience with this name already exists in this workspace. Select the saved audience instead of creating a duplicate.";
    if(message?.includes("customer_contact_required"))return "The selected customer does not have a contact for this channel. Add the email or phone number to the customer record and try again.";
    if(message?.includes("approved_whatsapp_template_required"))return "This WhatsApp template is not approved by the messaging provider yet. Keep the campaign in Draft until provider approval is recorded.";
    if(message?.includes("recipient_count_outside_daily_cap")||message?.includes("daily_cap_reached"))return "The audience has no eligible recipients or exceeds the workspace daily sending limit. Review consent, filters and the daily cap.";
    if(message?.includes("audience_changed_new_approval_required"))return "The audience or consent changed after approval. Request a new approval before queueing.";
    return message || "Could not save the campaign.";
  };
  const current=data?.campaigns.find(r=>r.id===selected);
  return <PageShell title="Campaigns" subtitle="Manage customer audiences, consent and campaign drafts." group="customers">
    {error && <p role="alert">{error} <button onClick={()=>refresh(x=>x+1)}>Retry</button></p>}
    {notice && <p role="status">{notice}</p>}{!data?<p>Loading campaigns…</p>:<>
      <details className={section}><summary>Customer consent and suppression</summary><form onSubmit={submit("consent")} className="space-y-2"><label>Customer<select name="customer" required className={field}>{data.customers.map(customer=><option key={customer.id} value={customer.id}>{customer.name} · Email: {customer.email||"not saved"} · Phone: {customer.phone||"not saved"}</option>)}</select></label>{channel}
        <label>Permission<select name="granted" className={field}><option value="no">Unsubscribe / Do not contact</option><option value="yes">Consent recorded</option></select></label>
        <label>Consent or suppression evidence<input name="evidence" required minLength={3} className={field} placeholder="Source, date, request or evidence reference"/></label><Button disabled={busy}>Save consent</Button></form>
        <div className="mt-4 border-t pt-3"><h3 className="font-semibold">Suppressed contacts</h3><p className="text-xs text-slate-500">Contacts marked unsubscribed or Do Not Contact are excluded by the consent checks.</p>
          {(data.consents||[]).filter(item=>!item.granted).length===0?<p className="mt-2 text-sm text-slate-500">No suppressed contacts recorded.</p>:
            <ul className="mt-2 space-y-2">{data.consents.filter(item=>!item.granted).map(item=><li key={item.id} className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm">{item.destination} · {item.channel} · Suppressed · {item.evidence}</li>)}</ul>}
        </div>
      </details>
      <section className={section}><h2 className="font-semibold">Audiences</h2><form onSubmit={submit("audience")} className="mt-2 space-y-2">
        <label>New audience name<input name="name" required className={field}/></label><label>Company filter<input name="company" className={field} placeholder="All consenting customers"/></label><Button disabled={busy}>Save audience</Button></form>
        <div className="mt-4 border-t pt-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Saved audiences ({data.audiences.length})</h3><input aria-label="Search saved audiences" value={audienceSearch} onChange={event=>setAudienceSearch(event.target.value)} placeholder="Search audiences…" className={field+" max-w-xs"}/></div>
          {!visibleAudiences.length?<p className="mt-3 text-sm text-slate-500">{data.audiences.length?"No audiences match this search.":"No saved audiences yet."}</p>:
            <div className="mt-3 grid gap-2 sm:grid-cols-2">{visibleAudiences.map(a=><article key={a.id} className="rounded-lg border bg-slate-50 p-3"><strong>{a.name}</strong><p className="text-xs text-slate-500">{a.company_filter||"All companies"} · Saved</p><button type="button" className="mt-2 text-xs font-semibold text-blue-700 underline" onClick={()=>setSelectedAudience(a.id)}>Use this audience</button></article>)}</div>}
        </div>
      </section>
      <details className={section}><summary>Create message template</summary><form onSubmit={submit("template")}>
        <label>Template name<input name="name" required className={field}/></label>{channel}<label>Subject<input name="subject" required className={field}/></label>
        <label>Message<textarea name="body" required maxLength={8000} className={field}/></label><label>WhatsApp provider template name<input name="provider_template" className={field}/></label><Button disabled={busy}>Save template</Button></form></details>
      <form className={section} onSubmit={submit("draft")}><h2>New campaign</h2><label>Campaign name<input name="name" required className={field}/></label>
        <label>Audience<select name="audience" required className={field} value={selectedAudience} onChange={event=>setSelectedAudience(event.target.value)}><option value="">Choose a saved audience</option>{options(data.audiences)}</select></label><label>Template<select name="template" required className={field}>{options(data.templates)}</select></label>
        <label>Scheduled time<input name="schedule" type="datetime-local" required className={field}/></label><Button disabled={busy}>Save draft</Button></form>
      {!data.campaigns.length?<p>No campaigns yet.</p>:data.campaigns.map(c=><p key={c.id}><button className="text-violet-700 underline" onClick={()=>{setPreview(null);setParams({campaign:c.id});}}>{c.name}</button> · {c.status}</p>)}
      {current && <section className={section}><h2>{current.name}</h2>
        <div className="rounded-lg border bg-slate-50 p-3 text-sm"><h3 className="font-semibold">Launch readiness checklist</h3>
          <ul className="mt-2 space-y-1 text-slate-700">
            <li>✓ Audience selected: {data.audiences.find(a=>a.id===current.audience_id)?.name||"saved audience"}</li>
            <li>✓ Message template selected: {data.templates.find(t=>t.id===current.template_id)?.name||"saved template"}</li>
            <li>{data.templates.find(t=>t.id===current.template_id)?.channel==="whatsapp" ? (data.templates.find(t=>t.id===current.template_id)?.provider_approved_at?"✓ WhatsApp template approval recorded":"⚠ WhatsApp provider template approval is missing") : "Email provider connection is checked by the server when send approval is requested."}</li>
            <li>Consent and recipient suppression are rechecked by the server before messages are queued.</li>
            <li>A/B experiment allocations, when enabled, must total exactly 100% before queueing.</li>
            <li>Campaign remains Draft until provider and compliance checks pass and the required approval is granted.</li>
          </ul>
        </div>
        {current.status==="draft" && <details className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">Event-triggered campaign rules</summary>
          <p className="mt-2 text-xs text-slate-500">Lead created, deal won and invoice overdue events are captured automatically. Review or skip each event; reviewing it does not send a message or bypass consent, provider checks or campaign approval.</p>
          <form onSubmit={submit("automation_rule")} className="mt-3 flex flex-wrap items-end gap-2">
            <label>Trigger<select name="trigger_type" className={field}><option value="lead_created">Lead created</option><option value="deal_won">Deal won</option><option value="invoice_overdue">Invoice overdue</option></select></label>
            <Button disabled={busy}>Add trigger rule</Button>
          </form>
          <ul className="mt-3 space-y-1 text-sm">{data.automation_rules.filter(rule=>rule.campaign_id===selected).map(rule=><li key={rule.id}>{({lead_created:"Lead created",deal_won:"Deal won",invoice_overdue:"Invoice overdue"})[rule.trigger_type]} · {rule.enabled?"Enabled":"Disabled"}</li>)}</ul>
          <div className="mt-3 border-t pt-2"><strong>Triggered events and review queue</strong>
            {data.automation_events.filter(event=>data.automation_rules.some(rule=>rule.id===event.rule_id && rule.campaign_id===selected)).length===0?<p className="text-xs text-slate-500">No events captured yet.</p>:
              <div className="mt-2 space-y-2">{data.automation_events.filter(event=>data.automation_rules.some(rule=>rule.id===event.rule_id && rule.campaign_id===selected)).slice(0,20).map(event=><div key={event.id} className="rounded-lg border bg-white p-2 text-xs">
                <p>{event.event_type.replaceAll("_"," ")} · {event.source_entity_id.slice(0,8)} · {event.status}</p>
                {event.status==="pending_review"&&<div className="mt-2 flex gap-2"><button type="button" className="font-semibold text-blue-700 underline" disabled={busy} onClick={()=>reviewAutomationEvent(event.id,"processed")}>Mark reviewed</button><button type="button" className="font-semibold text-slate-600 underline" disabled={busy} onClick={()=>reviewAutomationEvent(event.id,"skipped")}>Skip event</button></div>}
              </div>)}</div>}
          </div>
        </details>}
        {current.status==="draft" && <details className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">A/B testing</summary>
          <form onSubmit={submit("experiment")} className="mt-3 grid gap-2 sm:grid-cols-2">
            <label>Experiment name<input name="name" required maxLength={120} className={field} placeholder="Subject line test"/></label>
            <label>Primary metric<select name="primary_metric" className={field}><option value="revenue">Attributed revenue</option><option value="sent">Successful sends</option></select></label>
            <Button disabled={busy} className="sm:col-span-2">Create experiment</Button>
          </form>
          {data.experiments.filter(item=>item.campaign_id===selected).map(experiment=><div key={experiment.id} className="mt-3 rounded-lg bg-slate-50 p-3">
            <strong>{experiment.name}</strong><p className="text-xs text-slate-500">Primary metric: {experiment.primary_metric} · {experiment.status}</p>
            <form onSubmit={submit("variant")} className="mt-3 grid gap-2 sm:grid-cols-2">
              <input type="hidden" name="experiment" value={experiment.id}/>
              <label>Variant key<input name="variant_key" required maxLength={40} className={field} placeholder="A or B"/></label>
              <label>Message template<select name="template" required className={field}>{options(data.templates)}</select></label>
              <label>Allocation %<input name="allocation_percent" type="number" min="1" max="100" required className={field}/></label>
              <Button disabled={busy}>Add variant</Button>
            </form>
            <ul className="mt-2 space-y-1 text-sm">{data.variants.filter(v=>v.experiment_id===experiment.id).map(v=><li key={v.id}>{v.variant_key} · {data.templates.find(t=>t.id===v.template_id)?.name||"Template"} · {v.allocation_percent}%</li>)}</ul>
            <p className="mt-1 text-xs text-slate-500">Variant allocations must total 100%. The server assigns recipients consistently and records variant-level outcomes.</p>
          </div>)}
        </details>}
        <Button disabled={busy} onClick={()=>run("preview",{campaign:selected})}>Preview audience and message</Button>
        <Button disabled={busy} onClick={async()=>{setBusy(true);setError("");try{const r=await supabase.rpc("main_workspace_campaign_result",{w:ws,p_campaign:selected});if(r.error||r.data?.ok===false)throw new Error(r.error?.message||"Campaign results are unavailable.");setResults({...r.data,id:selected});}catch(issue){setError(issue.message||"Could not load results.");}finally{setBusy(false);}}}>View campaign results</Button>
        {["queued","finished"].includes(current.status) && <details><summary>Attribute an issued invoice</summary><form onSubmit={submit("attribute")}>
          <label>Sent message ID<input name="message" required className={field}/></label><label>Invoice ID<input name="invoice" required className={field}/></label><Button disabled={busy}>Link invoice</Button></form></details>}
        {results?.id===selected && <div><p>Messages: {Object.entries(results.messages).map(([k,v])=>k+" "+v).join(", ")||"None"}</p><p>Attributed invoice revenue: {Object.entries(results.attributed_revenue).map(([k,v])=>k+" "+v).join(", ")||"None"}</p>
          {results.variants?.length>0 && <div className="mt-2 border-t pt-2"><strong>Variant results</strong>{results.variants.map(item=><p key={item.variant}>{item.variant} · {item.sent} sent · {Object.entries(item.attributed_revenue||{}).map(([currency,total])=>currency+" "+total).join(", ")||"No attributed revenue"}</p>)}</div>}</div>}
        {preview && <div><p>{preview.count} consenting recipients</p><strong>{preview.subject}</strong><p>{preview.body}</p></div>}
        {current.status==="draft" && <Button disabled={busy} onClick={()=>run("request",{campaign:selected})}>Request send approval</Button>}
        {current.status==="queued" && <Button disabled={busy} onClick={async()=>{setBusy(true);setError("");try{
          const {data:r,error:issue}=await supabase.functions.invoke("workspace-platform",{body:{action:"marketing.dispatch",campaignId:selected}});
          if(issue || !r?.ok)throw new Error("Could not confirm delivery. Check the campaign before retrying.");
          setNotice(r.status);refresh(x=>x+1);
        }catch(e){setError(e.message);}finally{setBusy(false);}}}>Send due messages</Button>}
        {current.status==="awaiting_approval" && <Button disabled={busy} onClick={()=>run("queue",{campaign:selected})}>Queue approved campaign</Button>}</section>}
      <p className="text-xs text-slate-500">Live delivery is gated by provider configuration, recipient consent, country rules and approval. Plivex does not mark an unverified provider as ready.</p>
    </>}</PageShell>;
}
