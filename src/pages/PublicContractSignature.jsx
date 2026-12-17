import PublicWorkspaceAction from "@/components/workspace/PublicWorkspaceAction";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/api/backendClient";

export default function PublicContractSignature() {
  const { token } = useParams();
  const [doc,setDoc]=useState(null), [error,setError]=useState(""), [saved,setSaved]=useState(false);
  const [mode,setMode]=useState("type"), [strokes,setStrokes]=useState([]), [busy,setBusy]=useState(false);
  const drawing=useRef(false);
  const asciiReady=doc ? Array.from(String(doc.title||"")+"\n"+String(doc.body||"")+"\\n"+String(doc.signerEmail||"")).every(character=>{const code=character.charCodeAt(0);return code===9||code===10||code===13||(code>=32&&code<=126);}) : false;
  useEffect(()=>{
    let active=true;
    setDoc(null); setError(""); setSaved(false); setStrokes([]);
    supabase.functions.invoke("workspace-platform",{body:{action:"contract.preview",token}}).then(({data,error:problem})=>{
      if (!active) return;
      if (data?.code==="SIGNATURE_FONT_UNAVAILABLE") setError("This contract uses characters the current signing PDF cannot faithfully embed. Ask the sender for a PDF-compatible version before signing.");
      else if (problem || !data?.ok) setError("This link is unavailable or has expired.");
      else {setDoc(data);setSaved(data.status==="signed");}
    }).catch(() => { if (active) setError("Could not load this contract. Check your connection and try again."); });
    return ()=>{active=false;};
  },[token]);
  const point=e=>{
    const rect=e.currentTarget.getBoundingClientRect();
    return [[e.clientX,rect.left,rect.width],[e.clientY,rect.top,rect.height]].map(([at,start,size])=>Math.min(1000,Math.max(0,Math.round(1000*(at-start)/size))));
  };
  const submit=async e=>{
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const signerName=String(form.get("name")||"").trim();
    if (!/^[ -~]{2,160}$/.test(signerName)) {setError("Enter your full name using standard English characters for this signing flow.");return;}
    if (!asciiReady) {setError("This contract version needs an embedded PDF font before it can be signed.");return;}
    const lines=strokes.filter(line=>line.length>=2);
    if (mode==="draw" && !lines.length) {setError("Draw your signature first.");return;}
    setBusy(true); setError("");
    try {
      const {data,error:problem}=await supabase.functions.invoke("workspace-platform",{body:{action:"contract.complete",token,name:form.get("name"),consent:form.has("consent"),strokes:mode==="draw"?lines:null}});
      if (problem || !data?.ok) throw new Error("Could not confirm the signed copy. Check your name and try again with this link.");
      setSaved(true);
    } catch (issue) {setError(issue.message);} finally {setBusy(false);}
  };
  return <PublicWorkspaceAction title={saved ? "Signed copy saved" : "Review and sign"} wide>
    {error && <p role="alert">{error}</p>}
    {!doc && !error && <p role="status">Loading contract…</p>}
    {saved ? <p role="status">The sender can open the signed PDF and its certificate in Document Vault.</p> : doc && <>
      <h2 className="text-xl font-semibold">{doc.title}</h2>
      <p className="text-sm text-slate-600">Version {doc.revision} · For {doc.signerName} ({doc.signerEmail}) · Expires {new Date(doc.expiresAt).toLocaleDateString()}</p>
      <article className="whitespace-pre-wrap rounded-lg border p-4">{doc.body}</article>
      {doc.signingNotice && <aside className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950">{doc.signingNotice}</aside>}
      {!asciiReady && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">This version contains non-ASCII characters. It can be reviewed here, but cannot be signed until the sender provides a version with supported embedded fonts.</p>}
      <p className="break-all text-xs">Document hash {doc.documentHash}</p>
      <form onSubmit={submit} className="space-y-4">
        <label>Full name<input required minLength={2} maxLength={160} pattern="[ -~]{2,160}" title="Use standard English characters for this signing flow." name="name" className="block w-full rounded border p-2"/></label>
        <label>Signature method<select className="block rounded border p-2" value={mode} onChange={e=>setMode(e.target.value)}><option value="type">Type my name</option><option value="draw">Draw my signature</option></select></label>
        {mode==="draw" && <div><svg aria-label="Draw signature here" viewBox="0 0 1000 1000" preserveAspectRatio="none" className="h-36 w-full touch-none rounded border bg-white"
          onPointerDown={e=>{if (strokes.length>=32) return; const p=point(e);e.currentTarget.setPointerCapture(e.pointerId);drawing.current=true;setStrokes(lines=>[...lines,[p]]);}}
          onPointerMove={e=>{if (!drawing.current) return;const p=point(e);setStrokes(lines=>lines.length && lines.at(-1).length<250?[...lines.slice(0,-1),[...lines.at(-1),p]]:lines);}}
          onPointerUp={()=>{drawing.current=false;}} onPointerCancel={()=>{drawing.current=false;}}>
          {strokes.map((line,i)=><polyline key={i} points={line.map(p=>p.join(",")).join(" ")} fill="none" stroke="black" strokeWidth="2" vectorEffect="non-scaling-stroke"/>)}</svg>
          <button type="button" onClick={()=>setStrokes([])}>Clear drawing</button></div>}
        <label className="block"><input name="consent" type="checkbox" required/> {doc.consent}</label>
        <button className="rounded bg-violet-700 px-4 py-2 text-white" disabled={busy||!asciiReady}>{busy?"Saving signed copy…":"Sign contract"}</button>
      </form>
    </>}
  </PublicWorkspaceAction>;
}
