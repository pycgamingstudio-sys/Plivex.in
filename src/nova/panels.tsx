import {useEffect,useState} from 'react';
import type {Block,Memory,NovaAdapter,Project,Schedule,Settings} from './types';
import {Rich} from './markdown';
const uid=()=>Math.random().toString(36).slice(2,10);
const Off=({what}:{what:string})=><p className="nv-empty">Not connected: adapter.{what} is missing.</p>;
function useList<T>(load?:()=>Promise<T[]>){const [l,setL]=useState<T[]>([]);const [err,setErr]=useState('');
  const r=()=>{if(!load)return;setErr('');load().then(setL).catch(e=>setErr(String(e?.message||e)));};useEffect(r,[]);return {l,err,r};}
export function MemoryView({adapter}:{adapter:NovaAdapter}){
  const {l,err,r}=useList<Memory>(adapter.listMemory&&(()=>adapter.listMemory!()));const [t,setT]=useState('');
  if(!adapter.listMemory||!adapter.saveMemory)return <Off what="listMemory / saveMemory"/>;
  return <div className="nv-page"><h3>Memory</h3><p className="nv-muted">Business facts Nova should remember (e.g. "Owner is Yashvant Sharma", "GST invoices only").</p>
    <div className="nv-row"><input className="nv-in" style={{flex:1}} value={t} placeholder="Add something to remember" onChange={e=>setT(e.target.value)}/>
    <button className="nv-btn" disabled={!t.trim()} onClick={async()=>{await adapter.saveMemory!({id:uid(),text:t.trim()});setT('');r();}}>Save</button></div>
    {err&&<div className="nv-status bad">{err}</div>}{!l.length&&!err&&<p className="nv-empty">Nothing saved yet.</p>}
    {l.map(m=><div className="nv-card nv-row" key={m.id}><span style={{flex:1}}>{m.text}</span><button className="nv-link" onClick={async()=>{await adapter.deleteMemory?.(m.id);r();}}>Delete</button></div>)}</div>;
}
const WHEN=['Every day, 9:00 AM','Every Monday, 9:00 AM','1st of every month, 9:00 AM'];
export function ScheduleView({adapter}:{adapter:NovaAdapter}){
  const {l,err,r}=useList<Schedule>(adapter.listSchedules&&(()=>adapter.listSchedules!()));const [p,setP]=useState('');const [w,setW]=useState(WHEN[0]);
  if(!adapter.listSchedules||!adapter.saveSchedule)return <Off what="listSchedules / saveSchedules"/>;
  return <div className="nv-page"><h3>Scheduled tasks</h3><p className="nv-muted">Nova runs these on time and posts the result in a chat.</p>
    <textarea className="nv-in" rows={2} value={p} placeholder="e.g. Send me yesterday's sales and pending invoices" onChange={e=>setP(e.target.value)}/>
    <div className="nv-row"><select className="nv-in" value={w} onChange={e=>setW(e.target.value)}>{WHEN.map(x=><option key={x}>{x}</option>)}</select>
    <button className="nv-btn" disabled={!p.trim()} onClick={async()=>{await adapter.saveSchedule!({id:uid(),prompt:p.trim(),when:w,enabled:true});setP('');r();}}>Schedule</button></div>
    {err&&<div className="nv-status bad">{err}</div>}{!l.length&&!err&&<p className="nv-empty">No scheduled tasks.</p>}
    {l.map(s=><div className="nv-card" key={s.id}><b>{s.prompt}</b><div className="nv-row"><small>{s.when}</small><span style={{flex:1}}/>
      <label><input type="checkbox" checked={s.enabled} onChange={async e=>{await adapter.saveSchedule!({...s,enabled:e.target.checked});r();}}/> On</label>
      <button className="nv-link" onClick={async()=>{await adapter.deleteSchedule?.(s.id);r();}}>Delete</button></div></div>)}</div>;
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