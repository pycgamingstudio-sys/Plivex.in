import {useEffect,useRef,useState} from 'react';
import type {Block,Memory,NovaAdapter,Project,Schedule,Settings} from './types';
import {Rich} from './markdown';
const uid=()=>crypto.randomUUID();
const Off=({what}:{what:string})=><p className="nv-empty">Not connected: adapter.{what} is missing.</p>;
function useList<T>(load?:()=>Promise<T[]>){const [l,setL]=useState<T[]>([]);const [err,setErr]=useState('');
  const r=()=>{if(!load)return;setErr('');load().then(setL).catch(e=>setErr(String(e?.message||e)));};useEffect(r,[]);return {l,err,r};}
export function MemoryView({adapter}:{adapter:NovaAdapter}){
  const [items,setItems]=useState<Memory[]>([]);
  const [draft,setDraft]=useState("");
  const [edit,setEdit]=useState<Memory|null>(null);
  const [remove,setRemove]=useState<Memory|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const generation=useRef(0);
  async function refresh(mutate?:()=>Promise<void>){
    const token=++generation.current;
    setBusy(true);setError("");
    try{
      if(mutate)await mutate();
      if(token!==generation.current)return;
      setDraft("");setEdit(null);setRemove(null);setItems([]);
      const rows=await adapter.listMemory!();
      if(token===generation.current)setItems(rows);
    }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:"Could not load memory.");}
    finally{if(token===generation.current)setBusy(false);}
  }
  useEffect(()=>{if(adapter.listMemory)void refresh();return()=>{generation.current++;};},[adapter]);
  if(!adapter.listMemory||!adapter.saveMemory)return <Off what="listMemory / saveMemory"/>;
  return <div className="nv-page"><h3>Memory</h3>
    <p className="nv-muted">Save preferences, corrections and goals. New notes are personal. Editing keeps the original visibility.</p>
    <textarea className="nv-in" rows={3} style={{width:"100%"}} disabled={busy} maxLength={4000}
      value={draft} placeholder="Example: Our monthly collection target is ₹5 lakh" aria-label="Memory text" onChange={e=>setDraft(e.target.value)}/>
    <div className="nv-row">
      <button className="nv-btn" disabled={busy||!draft.trim()} onClick={()=>refresh(()=>adapter.saveMemory!({...edit,id:edit?.id||uid(),text:draft.trim()}))}>{edit?"Update memory":"Save"}</button>
      {edit&&<button className="nv-link" disabled={busy} onClick={()=>{setEdit(null);setDraft("");}}>Cancel</button>}
      <button className="nv-link" disabled={busy} onClick={()=>refresh()}>Refresh</button>
    </div>
    {error&&<p role="alert" className="nv-status bad">{error}</p>}
    {busy&&<p role="status">Updating memory…</p>}
    {!busy&&!error&&!items.length&&<p>No saved memories yet.</p>}
    {items.map(m=><div className="nv-card" key={m.id}>
      <small>{m.scope||"personal"}</small><p style={{overflowWrap:"anywhere"}}>{m.text}</p>
      {m.editable&&m.revision&&<div className="nv-row">
        <button className="nv-link" disabled={busy} onClick={()=>{setDraft(m.text);setEdit(m);setRemove(null);}}>Edit</button>
        {adapter.deleteMemory&&(remove?.id===m.id?<><button className="nv-link" disabled={busy} onClick={()=>refresh(()=>adapter.deleteMemory!(m.id,m.revision))}>Confirm deletion</button>
          <button className="nv-link" onClick={()=>setRemove(null)}>Keep</button></>:<button className="nv-link" disabled={busy} onClick={()=>setRemove(m)}>Delete</button>)}
      </div>}
    </div>)}
  </div>;
}
const reports=["Business overview","Overdue invoices report","Pending invoices report","Low stock alerts","Sales summary","Expense summary"];
export function ScheduleView({adapter}:{adapter:NovaAdapter}){
  const {l,err,r}=useList<Schedule>(adapter.listSchedules&&(()=>adapter.listSchedules!()));
  const [prompt,setPrompt]=useState(reports[0]);
  const [frequency,setFrequency]=useState("daily");
  const [time,setTime]=useState("09:00");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [deleting,setDeleting]=useState("");
  const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
  async function apply(fn:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError("");
    try{await fn();setDeleting("");r();}
    catch(e){setError(e instanceof Error?e.message:"Could not update this schedule.");}
    finally{setBusy(false);}
  }
  if(!adapter.listSchedules||!adapter.saveSchedule)return <Off what="listSchedules / saveSchedules"/>;
  const duplicate=l.some(row=>row.enabled&&row.prompt===prompt&&row.timezone===timezone&&row.schedule_kind===frequency&&row.metadata?.localTime===time);
  return <div className="nv-page"><h3>Scheduled reports</h3>
    <p className="nv-muted">Read-only checks in {timezone}. These reports cannot send payments or contact customers.</p>
    <div className="nv-card" style={{display:"grid",gap:12}}>
      <label>Report<select className="nv-in" style={{width:"100%"}} value={prompt} onChange={e=>setPrompt(e.target.value)}>{reports.map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Repeat<select className="nv-in" style={{width:"100%"}} value={frequency} onChange={e=>setFrequency(e.target.value)}>
        <option value="daily">Daily</option><option value="weekly">Every Monday</option><option value="monthly">First day of each month</option>
      </select></label>
      <label>Local time <input className="nv-in" type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>
      <button className="nv-btn" disabled={busy||duplicate||!time} onClick={()=>apply(()=>adapter.saveSchedule!({id:uid(),prompt,when:frequency,schedule_kind:frequency,timezone,metadata:{localTime:time,weekday:1,dayOfMonth:1},enabled:true}))}>{duplicate?"Already scheduled":"Schedule report"}</button>
    </div>
    {(error||err)&&<p role="alert" className="nv-status bad">{error||err}</p>}
    {!l.length&&!err&&<p className="nv-empty">No scheduled reports yet.</p>}
    {l.map(s=><div key={s.id} className="nv-card">
      <b>{s.prompt}</b><p>{s.when} · {s.timezone}</p>
      {s.enabled&&s.next_run_at&&<p>Next run in your local time · {new Date(s.next_run_at).toLocaleString()}</p>}
      <p role="status">{s.enabled?"Active":"Paused"} · {s.last_status||"No run yet"}</p>
      {s.history?.length?<details><summary>Recent runs</summary>{s.history.map(h=><p key={h.at}>{new Date(h.at).toLocaleString()} · {h.status}</p>)}</details>:null}
      <div className="nv-row" style={{flexWrap:"wrap"}}>
        <button disabled={busy} className="nv-link" onClick={()=>apply(()=>adapter.saveSchedule!({...s,enabled:!s.enabled}))}>{s.enabled?"Pause":"Resume"}</button>
        {adapter.deleteSchedule&&(deleting===s.id?<><button disabled={busy} className="nv-link" onClick={()=>apply(()=>adapter.deleteSchedule!(s.id))}>Confirm deletion</button><button className="nv-link" onClick={()=>setDeleting("")}>Keep</button></>:<button className="nv-link" onClick={()=>setDeleting(s.id)}>Delete</button>)}
      </div>
    </div>)}
  </div>;
}
export function SettingsView({s,set}:{s:Settings;set:(s:Settings)=>void}){
  return <div className="nv-page"><h3>Settings</h3>
    <label className="nv-card">Voice input language<select className="nv-in" value={s.voiceLang} onChange={e=>set({...s,voiceLang:e.target.value})}><option value="hi-IN">Hindi / Hinglish</option><option value="en-IN">English (India)</option><option value="en-US">English (US)</option></select></label>
    <label className="nv-card nv-row"><span style={{flex:1}}>Read replies aloud automatically</span><input type="checkbox" checked={s.autoSpeak} onChange={e=>set({...s,autoSpeak:e.target.checked})}/></label></div>;
}
export function ArtifactModal({a,onClose}:{a:Extract<Block,{type:'artifact'}>;onClose:()=>void}){
  const dl=()=>{const u=URL.createObjectURL(new Blob([a.content],{type:'text/markdown'}));const x=document.createElement('a');x.href=u;x.download=a.title.replace(/\W+/g,'-')+'.md';x.click();URL.revokeObjectURL(u);};
  return <div className="nv-modal" role="dialog" aria-label={a.title}><div className="nv-sheet"><div className="nv-row"><b style={{flex:1}}>{a.title}</b>
    <button className="nv-link" onClick={()=>navigator.clipboard?.writeText(a.content)}>Copy</button><button className="nv-link" onClick={dl}>Download</button><button className="nv-link" onClick={()=>window.print()}>Print</button><button className="nv-ic" onClick={onClose} aria-label="Close">×</button></div>
    <div className="nv-scrollarea"><Rich text={a.content}/></div></div></div>;
}
export function ProjectsView({adapter,onPick}:{adapter:NovaAdapter;onPick:(id:string)=>void}){
  const {l,err,r}=useList<Project>(adapter.listProjects&&(()=>adapter.listProjects!()));const [n,setN]=useState('');
  if(!adapter.listProjects||!adapter.saveProject)return <Off what="listProjects / saveProject"/>;
  return <div className="nv-page"><h3>Projects</h3><p className="nv-muted">Group chats by topic, e.g. "Month-end" or "Stock".</p>
    <div className="nv-row"><input className="nv-in" style={{flex:1}} value={n} placeholder="New project name" onChange={e=>setN(e.target.value)}/>
    <button className="nv-btn" disabled={!n.trim()} onClick={async()=>{await adapter.saveProject!({id:uid(),name:n.trim()});setN('');r();}}>Create</button></div>
    {err&&<div className="nv-status bad">{err}</div>}{!l.length&&!err&&<p className="nv-empty">No projects yet.</p>}
    {l.map(p=><button className="nv-card nv-art" key={p.id} onClick={()=>onPick(p.id)}><b>{p.name}</b><small>Open its chats</small></button>)}</div>;
}