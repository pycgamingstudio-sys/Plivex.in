import {useCallback,useEffect,useRef,useState} from 'react';
import type {Activity,NovaAdapter,SetupStep,Task,Hit} from './types';
const Off=({what}:{what:string})=><p className="nv-empty">Not connected: adapter.{what} is missing.</p>;
function useAsync<T>(fn?:()=>Promise<T>){const [d,setD]=useState<T|null>(null);const [err,setErr]=useState('');const fnRef=useRef(fn);fnRef.current=fn;
  const run=useCallback(()=>{const current=fnRef.current;if(!current)return;setErr('');setD(null);current().then(setD).catch(e=>setErr(String(e?.message||e)));},[]);useEffect(()=>{run();},[run]);return {d,err,run};}
const Err=({err,run}:{err:string;run:()=>void})=><div className="nv-status bad" role="alert">{err} <button className="nv-link" onClick={run}>Retry</button></div>;
export function TasksView({adapter,onAsk}:{adapter:NovaAdapter;onAsk:(p:string)=>void}){
 const {d,err,run}=useAsync<Task[]>(adapter.tasks?()=>adapter.tasks!():undefined);
 if(!adapter.tasks)return <Off what="tasks"/>;
 return <div className="nv-page"><div className="nv-row"><h3 style={{flex:1}}>Today's tasks</h3><button className="nv-link" onClick={run}>Refresh</button></div><p className="nv-muted">Follow-ups Nova found in your real data.</p>
 {err&&<Err err={err} run={run}/ >}{!d&&!err&&<p className="nv-empty">Loading…</p>}{d&&!d.length&&<p className="nv-empty">All clear. Nothing needs your attention right now.</p>}{d&&d.length>0&&<small className="nv-muted">Items your role cannot see are not shown.</small>}
 {d?.map(t=><div key={t.id} className={`nv-card nv-task ${t.severity}`}><b>{t.title}</b><span>{t.detail}</span><div className="nv-row"><button className="nv-btn ghost" onClick={()=>onAsk(t.prompt)}>Ask Nova</button>{t.waText&&(t.phone?<a className="nv-btn" href={`https://wa.me/${t.phone}?text=${encodeURIComponent(t.waText)}`} target="_blank" rel="noopener noreferrer">WhatsApp reminder</a>:<small className="nv-muted">No valid phone saved</small>)}</div></div>)}</div>;
}
export function SearchView({adapter,onAsk}:{adapter:NovaAdapter;onAsk:(p:string)=>void}){
 const [q,setQ]=useState('');const [hits,setHits]=useState<Hit[]|null>(null);const [err,setErr]=useState('');const seq=useRef(0);
 useEffect(()=>{if(!adapter.search)return;const n=++seq.current;if(q.trim().length<2){setHits(null);setErr('');return;}const t=setTimeout(()=>adapter.search!(q).then(r=>{if(n===seq.current){setHits(r);setErr('');}}).catch(e=>{if(n===seq.current)setErr(String(e?.message||e));}),300);return()=>clearTimeout(t);},[q,adapter]);
 if(!adapter.search)return <Off what="search"/>;
 const label={client:'Customer',invoice:'Invoice',stock:'Stock'} as const;
 return <div className="nv-page"><h3>Search</h3><input className="nv-in" autoFocus value={q} placeholder="Customer, invoice number or product" onChange={e=>setQ(e.target.value)}/>{err&&<div className="nv-status bad" role="alert">{err}</div>}{hits&&!hits.length&&<p className="nv-empty">No matches.</p>}{hits?.map(h=><button key={h.kind+h.id} className="nv-card nv-art" onClick={()=>onAsk(h.prompt)}><small className="nv-cap">{label[h.kind]}</small><b>{h.title}</b><small>{h.sub}</small></button>)}</div>;
}
const dayLabel=(iso:string)=>{const d=new Date(iso),t=new Date(),k=(x:Date)=>x.toDateString(),y=new Date(t.getTime()-864e5);return k(d)===k(t)?'Today':k(d)===k(y)?'Yesterday':d.toLocaleDateString(undefined,{day:'numeric',month:'short'});};
export function ActivityView({adapter}:{adapter:NovaAdapter}){
 const {d,err,run}=useAsync<Activity[]>(adapter.activity?()=>adapter.activity!():undefined);if(!adapter.activity)return <Off what="activity"/>;let last='';
 return <div className="nv-page"><div className="nv-row"><h3 style={{flex:1}}>Activity</h3><button className="nv-link" onClick={run}>Refresh</button></div>{err&&<Err err={err} run={run}/ >}{!d&&!err&&<p className="nv-empty">Loading…</p>}{d&&!d.length&&<p className="nv-empty">No activity yet.</p>}<ol className="nv-tl">{d?.map(e=>{const l=dayLabel(e.at),head=l!==last;last=l;return <li key={e.id} className={e.kind}>{head&&<small className="nv-cap">{l}</small>}<b>{e.title}</b>{e.sub&&<span>{e.sub}</span>}<time>{new Date(e.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></li>;})}</ol></div>;
}
export function SetupCard({adapter,onAsk}:{adapter:NovaAdapter;onAsk:(p:string)=>void}){
 const [s,setS]=useState<SetupStep[]|null>(null);useEffect(()=>{let active=true;adapter.setup?.().then(v=>{if(active)setS(v);}).catch(()=>{if(active)setS(null);});return()=>{active=false;};},[adapter]);
 if(!s||s.every(x=>x.done))return null;const n=s.filter(x=>x.done).length;
 return <div className="nv-card nv-setup"><div className="nv-row"><b style={{flex:1}}>Finish setting up</b><small>{n} of {s.length} done</small></div><div className="nv-bar" role="progressbar" aria-valuenow={n} aria-valuemax={s.length}><i style={{width:`${(n/s.length)*100}%`}}/></div>{s.map(x=>x.done?<div key={x.key} className="nv-step done">✓ {x.label}</div>:<button key={x.key} className="nv-step" onClick={()=>onAsk(x.prompt)}>○ {x.label} →</button>)}</div>;
}
