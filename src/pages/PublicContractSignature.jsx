import PublicWorkspaceAction from "@/components/workspace/PublicWorkspaceAction";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/api/backendClient";

export default function PublicContractSignature() {
  const { token } = useParams();
  const [doc,setDoc]=useState(null), [error,setError]=useState(""), [saved,setSaved]=useState(false);
  const [mode,setMode]=useState("type"), [strokes,setStrokes]=useState([]), [busy,setBusy]=useState(false);
  const drawing=useRef(false);
  useEffect(()=>{
    let active=true;
    setDoc(null); setError(""); setSaved(false); setStrokes([]);
    supabase.functions.invoke("workspace-platform",{body:{action:"contract.preview",token}}).then(({data,error:problem})=>{
      if (!active) return;
      if (problem || !data?.ok) setError("This link is unavailable or has expired.");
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
      <h2 className="text-xl font-semibold">{doc.title}</h2><p>Version {doc.revision} · For {doc.signerName}</p>
      <article className="whitespace-pre-wrap rounded-lg border p-4">{doc.body}</article>
      <p className="break-all text-xs">Document hash {doc.documentHash}</p>
      <form onSubmit={submit} className="space-y-4">
        <label>Full name<input required minLength={2} maxLength={160} name="name" className="block w-full rounded border p-2"/></label>
        <label>Signature method<select className="block rounded border p-2" value={mode} onChange={e=>setMode(e.target.value)}><option value="type">Type my name</option><option value="draw">Draw my signature</option></select></label>
        {mode==="draw" && <div><svg aria-label="Draw signature here" viewBox="0 0 1000 1000" preserveAspectRatio="none" className="h-36 w-full touch-none rounded border bg-white"
          onPointerDown={e=>{if (strokes.length>=32) return; const p=point(e);e.currentTarget.setPointerCapture(e.pointerId);drawing.current=true;setStrokes(lines=>[...lines,[p]]);}}
          onPointerMove={e=>{if (!drawing.current) return;const p=point(e);setStrokes(lines=>lines.length && lines.at(-1).length<250?[...lines.slice(0,-1),[...lines.at(-1),p]]:lines);}}
          onPointerUp={()=>{drawing.current=false;}} onPointerCancel={()=>{drawing.current=false;}}>
          {strokes.map((line,i)=><polyline key={i} points={line.map(p=>p.join(",")).join(" ")} fill="none" stroke="black" strokeWidth="2" vectorEffect="non-scaling-stroke"/>)}</svg>
          <button type="button" onClick={()=>setStrokes([])}>Clear drawing</button></div>}
        <label className="block"><input name="consent" type="checkbox" required/> {doc.consent}</label>
        <button className="rounded bg-violet-700 px-4 py-2 text-white" disabled={busy}>{busy?"Saving signed copy…":"Sign contract"}</button>
      </form>
    </>}
  </PublicWorkspaceAction>;
}
