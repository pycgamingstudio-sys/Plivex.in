import { useState } from "react";
import { supabase } from "@/api/backendClient";
import { buildGstr1OfflineWorkbook, encodeGstr1Workbook } from "@/global/tax/gstr1-offline-workbook";

const field = "block min-h-11 w-full rounded-xl border px-3";
const button = "min-h-11 rounded-xl border px-3 font-medium text-[#123BB0] disabled:opacity-50";
const download = (filename, content, type) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export default function WorkspaceGstr1Workbook({ workspaceId, from, to }) {
  const [policy, setPolicy] = useState({from, to, threshold:"", source:"", verified:false});
  const [noteFile, setNoteFile] = useState(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [output,setOutput] = useState(null);
  const save = async event => {
    event.preventDefault(); setBusy(true); setError(""); setOutput(null);
    try {
      if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(policy.threshold)) throw new Error("Enter the reviewed B2C Large threshold in rupees.");
      const reviewed = {from:policy.from, to:policy.to, source:policy.source, verified:policy.verified,
        b2clThresholdMinor: Math.round(Number(policy.threshold) * 100)};
      if (noteFile?.size > 1024*1024) throw new Error("Use a note breakdown JSON file up to 1 MB.");
      const notes = noteFile ? JSON.parse(await noteFile.text()) : {};
      if (typeof notes !== "object" || !notes || Array.isArray(notes) || Object.values(notes).some(lines =>
        !Array.isArray(lines) || lines.length > 500 || lines.some(line => !line || typeof line !== "object")))
        throw new Error("Each note ID must map to an array of reviewed line details.");
      const {data, error:issue} = await supabase.functions.invoke("workspace-india-compliance", {
        body:{action:"gstr1_portal_sources",workspace_id:workspaceId,from,to,policy:reviewed},
      });
      if (issue) {
        const detail = await issue.context?.clone?.().json().catch(()=>null);
        throw new Error(detail?.error || issue.message);
      }
      const result = buildGstr1OfflineWorkbook({gstin:data.gstin,from,to,rule:reviewed,
        documents:data.documents.map(doc=>doc.noteType ? {...doc,lines:notes[doc.id] || []} : doc)});
      download(`GSTR1-${from.slice(0,7)}.xlsx`,encodeGstr1Workbook(result.sheets),"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      setOutput(result);
    } catch (problem) { setError(problem.message || "Workbook could not be generated."); }
    finally { setBusy(false); }
  };
  return <details className="my-3 rounded-2xl border bg-blue-50/40 p-3 text-sm"><summary className="cursor-pointer font-semibold">GST Returns Offline Tool workbook</summary>
    <p className="my-2">This workbook uses selected period {from} to {to}. Import it into the official GST Returns Offline Tool and use that tool to generate the portal JSON.</p>
    <form onSubmit={save} className="grid gap-2 sm:grid-cols-2">
      <label>B2C Large threshold (₹)<input className={field} required value={policy.threshold} onChange={event=>setPolicy({...policy,threshold:event.target.value,verified:false})}/></label>
      <label>Official reference<input className={field} maxLength={500} required value={policy.source} onChange={event=>setPolicy({...policy,source:event.target.value,verified:false})}/></label>
      <label>Effective from<input className={field} type="date" required value={policy.from} onChange={event=>setPolicy({...policy,from:event.target.value,verified:false})}/></label>
      <label>Effective through<input className={field} type="date" required value={policy.to} onChange={event=>setPolicy({...policy,to:event.target.value,verified:false})}/></label>
      <label className="sm:col-span-2"><input required checked={policy.verified} type="checkbox" onChange={event=>setPolicy({...policy,verified:event.target.checked})}/> I checked this effective classification rule against the official source.</label>
      <label className="sm:col-span-2">Reviewed credit/debit note lines (JSON, if applicable)<input className={field} type="file" accept=".json,application/json" onChange={event=>setNoteFile(event.target.files[0] || null)}/></label>
      <p className="sm:col-span-2">Use the note ID as the key and include HSN, UQC, quantity, rate and taxable/tax amounts in paise for each line. Totals are checked against the posted note.</p>
      <button className={button} disabled={busy}>{busy ? "Checking posted records…" : "Validate and download Excel"}</button>
    </form>
    {error && <p role="alert" className="mt-2 whitespace-pre-wrap text-red-800">{error}</p>}
    {output && <button className={button} onClick={()=>download(`GSTR1-${output.policy.from}-ledger-evidence.json`,JSON.stringify({policy:output.policy,documents:output.evidence},null,2),"application/json")}>Download ledger evidence</button>}
  </details>;
}
