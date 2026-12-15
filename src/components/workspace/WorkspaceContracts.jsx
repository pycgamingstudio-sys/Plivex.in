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
  const retry = useRef(new Map());
  useEffect(() => {
    if (!ws) return;
    let live = true;
    setReady(false);
    const query = (table, cols) => supabase.from(table).select(cols).eq("workspace_id", ws);
    Promise.all([
      query("workspace_contracts","id,title,renewal_on").order("updated_at",{ascending:false}).limit(100),
      query("workspace_contract_templates","id,title").order("title").limit(100),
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
      if (result.error || !result.data?.ok) throw new Error(result.error?.message || "Could not save. Try again.");
      retry.current.delete(fingerprint); form.reset();
      setNotice(action === "request" ? "Sent to the approval queue." : "Saved.");
      if (action === "create") setParams({contract:id});
      refresh(n => n + 1);
    } catch (issue) { setError(issue.message); } finally { setBusy(false); }
  };
  const getLink = async id => {
    setBusy(true); setError(""); setLink("");
    try {
      const {data,error:problem} = await supabase.functions.invoke("workspace-platform",{body:{action:"contract.release",requestId:id}});
      if (problem || !data?.signUrl) throw new Error("Link unavailable. Check that a separate approver approved this request and it is still active.");
      setLink(data.signUrl); refresh(n=>n+1);
    } catch (issue) { setError(issue.message); } finally { setBusy(false); }
  };
  return <div className="mx-auto max-w-4xl space-y-4 p-4">
    <h1 className="text-2xl font-bold">Contracts</h1><p>Electronic signatures need legal review for your country and document type.</p>
    {error && <p role="alert">{error} <button onClick={()=>{setError("");refresh(n=>n+1);}}>Retry</button></p>}
    {notice && <p role="status">{notice}</p>}
    <form className={panel} onSubmit={submit("create")}><h2 className="font-semibold">New contract</h2>
      <label>Contract template<select name="template_id" className={field}><option value="">Write your own</option>{templates.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
      <label>Contract title<input name="title" required maxLength={180} className={field}/></label>
      <label>Contract text<textarea name="body" maxLength={32000} placeholder="Leave blank to use the template text" className={field}/></label>
      <label>Renewal date<input name="renewal_on" type="date" className={field}/></label><Button disabled={busy}>Save contract</Button></form>
    <details className={panel}><summary>New contract template</summary><form onSubmit={submit("template")}>
      <label>Template title<input required name="title" maxLength={180} className={field}/></label>
      <label>Template text<textarea required name="body" maxLength={32000} className={field}/></label><Button disabled={busy}>Save template</Button></form></details>
    {!ready ? <p role="status">Loading contracts…</p> : !list.length ? <p>No contracts yet.</p> :
      <ul className={panel}>{list.map(row=><li key={row.id}><button className="text-violet-700 underline" onClick={()=>{setLink("");setParams({contract:row.id});}}>{row.title}</button></li>)}</ul>}
    {ready && selected && versions.length>0 && <section key={selected} className={panel}>
      <h2 className="font-semibold">{list.find(r=>r.id===selected)?.title || "Contract versions"}</h2>
      {versions.map(v=><details key={v.id}><summary>Version {v.revision}</summary><p className="whitespace-pre-wrap">{v.body}</p><p className="break-all text-xs">Document hash {v.document_hash}</p></details>)}
      <form onSubmit={submit("revise")}><label>New version text<textarea name="body" required maxLength={32000} className={field}/></label><Button disabled={busy}>Save version</Button></form>
      <form onSubmit={submit("request")} className="space-y-2"><h3 className="font-semibold">Send for signature</h3>
        <label>Version<select name="version" className={field}>{versions.map(v=><option key={v.id} value={v.id}>Version {v.revision}</option>)}</select></label>
        <label>Signer name<input required name="name" minLength={2} maxLength={160} className={field}/></label>
        <label>Signer email<input required name="email" type="email" maxLength={254} className={field}/></label>
        <label>Link valid for days<input required name="days" type="number" min={1} max={30} defaultValue={7} className={field}/></label>
        <Button disabled={busy}>Request approval</Button></form>
      {requests.map(r=><div key={r.id}><p>{r.signer_name} · {r.status.replaceAll("_"," ")} · expires {new Date(r.expires_at).toLocaleDateString()}</p>
        {r.status!=="signed" && <Button disabled={busy} onClick={()=>getLink(r.id)}>Get approved signing link</Button>}</div>)}
      {link && <label>Signing link<input readOnly value={link} className={field} onFocus={e=>e.target.select()}/></label>}
    </section>}
  </PageShell>;
}
