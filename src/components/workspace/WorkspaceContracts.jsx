import PageShell from "@/components/PageShell";
import { ErrorState } from "@/components/ui/workspace";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { Button } from "@/components/ui/button";

const field = "block w-full rounded-lg border p-2 text-sm";
const panel = "space-y-3 rounded-xl border bg-white p-4";
const isoDay = value => value.toISOString().slice(0, 10);

export function ContractsCard({ home = false, onRetry } = {}) {
  const { user } = useAuth();
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    if (!user?.workspace_id) return;
    let live = true;
    const start = new Date(), end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 30);
    Promise.all([
      supabase.from("workspace_contracts").select("id,title,renewal_on").eq("workspace_id", user.workspace_id)
        .gte("renewal_on", isoDay(start)).lte("renewal_on", isoDay(end)).order("renewal_on").limit(5),
      supabase.from("workspace_contract_signature_requests").select("contract_id,id,expires_at,signer_name")
        .eq("workspace_id",user.workspace_id).eq("status","pending").gte("expires_at",start.toISOString())
        .lte("expires_at",end.toISOString()).order("expires_at").limit(5),
    ]).then(([renewals,signatures]) => {
      if (live) setState({data:renewals.data,signatures:signatures.data,error:renewals.error || signatures.error});
    });
    return () => { live = false; };
  }, [user?.workspace_id]);
  if (state?.error && home) return null;
  if (state?.error && onRetry) return <ErrorState message="Could not load this summary." onRetry={onRetry} />;
  return <section className={panel}><h2 className="font-semibold">Contract renewals</h2>
    {state.loading ? <p>Checking renewals…</p> : state.error ? <p role="alert">Could not check renewals.</p> :
      state.data?.length ? <ul>{state.data.map(row => <li key={row.id}><Link to={"/workspace/contracts?contract=" + row.id}>{row.title} · renews {row.renewal_on}</Link></li>)}</ul> :
        <p>No renewals in the next 30 days.</p>}
    {state.signatures?.map(row=><p key={row.id}><Link to={"/workspace/contracts?contract="+row.contract_id}>Signature for {row.signer_name} expires {new Date(row.expires_at).toLocaleDateString()}</Link></p>)}
    <Link className="text-violet-700 underline" to="/workspace/contracts">Open contracts</Link></section>;
}

export default function WorkspaceContracts() {
  const { user } = useAuth();
  const ws = user?.workspace_id;
  const [params, setParams] = useSearchParams();
  const selected = params.get("contract");
  const [list, setList] = useState([]), [templates, setTemplates] = useState([]);
  const [versions, setVersions] = useState([]), [requests, setRequests] = useState([]);
  const [reload, refresh] = useState(0), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [link, setLink] = useState("");
  const [certificateLink,setCertificateLink] = useState(null);
  const [templateSelection,setTemplateSelection] = useState("");
  const [templateQuery,setTemplateQuery] = useState("");
  const [templatePickerOpen,setTemplatePickerOpen] = useState(false);
  const [contractDraft,setContractDraft] = useState({title:"",body:""});
  const retry = useRef(new Map());
  const filteredTemplates=templates.filter(template=>template.title.toLowerCase().includes(templateQuery.trim().toLowerCase()));
  useEffect(() => {
    if (!ws) return;
    let live = true;
    setReady(false);
    const query = (table, cols) => supabase.from(table).select(cols).eq("workspace_id", ws);
    Promise.all([
      query("workspace_contracts","id,title,renewal_on").order("updated_at",{ascending:false}).limit(100),
      query("workspace_contract_templates","id,title,body").order("title").limit(100),
      selected ? query("workspace_contract_versions","id,revision,body,document_hash").eq("contract_id",selected).order("revision",{ascending:false}) : {},
      selected ? query("workspace_contract_signature_requests","id,status,signer_name,signer_email,expires_at,certificate_document_id").eq("contract_id",selected).order("created_at",{ascending:false}) : {},
    ]).then(([contracts, forms, revisions, signatures]) => {
      if (!live) return;
      if ([contracts,forms,revisions,signatures].some(item => item.error)) setError("Could not load contracts. Try again.");
      setList(contracts.data || []); setTemplates(forms.data || []); setVersions(revisions.data || []); setRequests(signatures.data || []); setReady(true);
    });
    return () => { live = false; };
  }, [ws,selected,reload]);
  const submit = action => async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].filter(([,v]) => v !== ""));
    const fingerprint = JSON.stringify([ws, selected, action, values]);
    if (!retry.current.has(fingerprint)) retry.current.set(fingerprint, crypto.randomUUID());
    const id = retry.current.get(fingerprint);
    setBusy(true); setError(""); setNotice("");
    try {
      let result;
      if (action === "request") {
        result = await supabase.rpc("main_workspace_request_contract_signature", { p_workspace:ws,p_id:id,
          p_version:values.version,p_name:values.name,p_email:values.email,p_days:Number(values.days) });
      } else {
        if (action === "revise") values.contract_id = selected;
        if (action === "create" && params.has("source")) {
          values.source_type = params.get("source"); values.source_id = params.get("id");
        }
        result = await supabase.rpc("main_workspace_contract_draft",{p_workspace:ws,p_action:action,p_id:id,p_values:values});
      }
      if (result.error || !result.data?.ok) {
        const raw = result.error?.message || result.data?.reason || "Could not save. Try again.";
        const message = raw.includes("workspace_approval_policies_action_type_check")
          ? "The contract.send approval action is not enabled in the database policy. Apply the Part 3 approval-policy migration, then retry."
          : raw.includes("approval_policy_not_found")
            ? "No active contract approval policy was found. Ask a workspace admin to enable contract approvals."
            : raw.includes("contract_access_denied") || raw.includes("42501")
              ? "Your workspace role needs document upload/sign and approval-request permissions for this action."
              : raw.includes("invalid_signer") ? "Enter a valid signer name and email address."
                : raw.includes("draft_retry_changed") ? "This save was already attempted with different content. Change the content and submit again."
                  : raw;
        throw new Error(message);
      }
      retry.current.delete(fingerprint); form.reset();
      if(action==="create"){setTemplateSelection("");setTemplateQuery("");setTemplatePickerOpen(false);setContractDraft({title:"",body:""});}
      setNotice(action === "request" ? "Approval request created. The contract remains pending until an authorised approver acts." : action === "template" ? "Template saved and added to the template selector." : "Saved.");
      if (action === "create") setParams({contract:id});
      refresh(n => n + 1);
    } catch (issue) { setError(issue.message); } finally { setBusy(false); }
  };
  const getLink = async id => {
    setBusy(true); setError(""); setLink(""); setCertificateLink(null);
    try {
      const {data,error:problem} = await supabase.functions.invoke("workspace-platform",{body:{action:"contract.release",requestId:id}});
      if (problem || !data?.signUrl) throw new Error("Link unavailable. Check that a separate approver approved this request and it is still active.");
      setLink(data.signUrl); refresh(n=>n+1);
    } catch (issue) { setError(issue.message); } finally { setBusy(false); }
  };
  const getCertificate = async documentId => {
    setBusy(true); setError(""); setCertificateLink(null); setLink("");
    try {
      const {data,error:problem}=await supabase.functions.invoke("workspace-platform",{body:{action:"contract.certificate",documentId}});
      if(problem||!data?.url)throw new Error("Signed certificate unavailable. Check your document-read permission and retry.");
      setCertificateLink({url:data.url,fileName:data.fileName,expiresInSeconds:data.expiresInSeconds});
    } catch(issue) { setError(issue.message); } finally { setBusy(false); }
  };
  return <PageShell title="Contracts" subtitle="Electronic signatures need legal review for your country and document type." group="sell">
    <div className="space-y-3">
    {error && <p role="alert">{error} <button onClick={()=>{setError("");refresh(n=>n+1);}}>Retry</button></p>}
    {notice && <p role="status">{notice}</p>}
    <form className={panel} onSubmit={submit("create")}><h2 className="font-semibold">New contract</h2>
      <label>Search saved templates<input className={field} role="combobox" aria-label="Search saved templates" aria-expanded={templatePickerOpen} aria-controls="contract-template-options" value={templateQuery} placeholder="Type a template title to search" onFocus={()=>setTemplatePickerOpen(true)} onChange={event=>{setTemplateQuery(event.target.value);setTemplateSelection("");setTemplatePickerOpen(true);}}/></label><input type="hidden" name="template_id" value={templateSelection}/>{templatePickerOpen&&<div id="contract-template-options" role="listbox" className="max-h-48 overflow-y-auto rounded-lg border bg-white p-1">{filteredTemplates.length?filteredTemplates.map(template=><button type="button" key={template.id} role="option" aria-selected={templateSelection===template.id} className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={()=>{setTemplateSelection(template.id);setTemplateQuery(template.title);setTemplatePickerOpen(false);setContractDraft({title:template.title,body:template.body.replaceAll("{{today}}",new Date().toLocaleDateString()).replaceAll("{{business_name}}",user?.business_name||"{{business_name}}")});}}>{template.title}</button>):<p className="px-3 py-2 text-xs text-slate-500">No matching saved templates. Save a template below or write your own contract.</p>}</div>}
      <label>Contract title<input name="title" required maxLength={180} className={field} value={contractDraft.title} onChange={event=>setContractDraft(v=>({...v,title:event.target.value}))}/></label>
      <label>Contract text<textarea name="body" required maxLength={32000} placeholder="Choose a template or enter the contract text" className={field} value={contractDraft.body} onChange={event=>setContractDraft(v=>({...v,body:event.target.value}))}/></label>
      <p className="text-xs text-slate-500">Template variables supported: {"{{today}}"} and {"{{business_name}}"}. Internal workspace identifiers are not inserted into signer-facing contracts.</p>
      <label>Renewal date<input name="renewal_on" type="date" className={field}/></label><Button disabled={busy}>Save contract</Button></form>
    <details className={panel}><summary>Create contract template</summary><form onSubmit={submit("template")}>
      <label>Template title<input required name="title" maxLength={180} className={field}/></label>
      <label>Template text<textarea required name="body" maxLength={32000} className={field}/></label><Button disabled={busy}>Save template</Button></form>
      <div className="border-t pt-3"><h3 className="text-sm font-semibold">Saved templates</h3>{templates.length?<ul className="mt-2 space-y-1 text-sm">{templates.map(template=><li key={template.id} className="flex items-center justify-between gap-2"><span>{template.title}</span><button type="button" className="text-violet-700 underline" onClick={()=>{setTemplateSelection(template.id);setTemplateQuery(template.title);setTemplatePickerOpen(false);setContractDraft({title:template.title,body:template.body.replaceAll("{{today}}",new Date().toLocaleDateString()).replaceAll("{{business_name}}",user?.business_name||"{{business_name}}")});}}>Use template</button></li>)}</ul>:<p className="mt-2 text-xs text-slate-500">No saved templates yet.</p>}</div></details>
    {!ready ? <p role="status">Loading contracts…</p> : !list.length ? <p>No contracts yet.</p> :
      <ul className={panel}>{list.map(row=><li key={row.id}><button className="text-violet-700 underline" onClick={()=>{setLink("");setCertificateLink(null);setParams({contract:row.id});}}>{row.title}</button></li>)}</ul>}
    {ready && selected && versions.length>0 && <section key={selected} className={panel}>
      <h2 className="font-semibold">{list.find(r=>r.id===selected)?.title || "Contract versions"}</h2>
      {versions.map(v=><details key={v.id}><summary>Version {v.revision}</summary><p className="whitespace-pre-wrap">{v.body}</p><p className="break-all text-xs">Document hash {v.document_hash}</p></details>)}
      <form onSubmit={submit("revise")}><label>New version text<textarea name="body" required maxLength={32000} className={field}/></label><Button disabled={busy}>Save New Version</Button></form>
      <form onSubmit={submit("request")} className="space-y-2"><h3 className="font-semibold">Send for signature</h3>
        <label>Version<select name="version" className={field}>{versions.map(v=><option key={v.id} value={v.id}>Version {v.revision}</option>)}</select></label>
        <label>Signer name<input required name="name" minLength={2} maxLength={160} className={field}/></label>
        <label>Signer email<input required name="email" type="email" maxLength={254} className={field}/></label>
        <label>Link valid for days<input required name="days" type="number" min={1} max={30} defaultValue={7} className={field}/></label>
        <Button disabled={busy}>Request approval</Button></form>
      {requests.map(r=><div key={r.id} className="space-y-2 border-t pt-3"><p>{r.signer_name} · {r.signer_email} · {r.status.replaceAll("_"," ")} · expires {new Date(r.expires_at).toLocaleDateString()}</p>
        {r.status==="awaiting_approval"&&<p className="text-xs text-amber-700">Awaiting a separate authorised approver. The signing link is not available yet.</p>}
        {r.status==="pending"&&<Button disabled={busy} onClick={()=>getLink(r.id)}>Get approved signing link</Button>}
        {r.status==="signed"&&r.certificate_document_id&&<Button disabled={busy} onClick={()=>getCertificate(r.certificate_document_id)}>Download signed certificate</Button>}
        {r.status==="signed"&&!r.certificate_document_id&&<p className="text-xs text-amber-700">Signature recorded; certificate archiving is still pending.</p>}</div>)}
      {link && <label>Signing link<input readOnly value={link} className={field} onFocus={e=>e.target.select()}/></label>}
      {certificateLink && <div role="status" className="rounded-lg border bg-slate-50 p-3 text-sm"><p className="font-semibold">Signed certificate is ready</p><a className="text-violet-700 underline" href={certificateLink.url} target="_blank" rel="noopener noreferrer" download={certificateLink.fileName}>{certificateLink.fileName || "Open signed PDF"}</a><p className="mt-1 text-xs text-slate-500">Secure link expires in {certificateLink.expiresInSeconds} seconds.</p></div>}
    </section>}
    </div>
  </PageShell>;
}
