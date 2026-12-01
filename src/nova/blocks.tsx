import {useState} from 'react';
import type {Block,NovaAdapter} from './types';
function Chart({b}:{b:Extract<Block,{type:'chart'}>}){
  const W=320,H=140,P=18,max=Math.max(...b.values,1),n=b.values.length,step=(W-P*2)/Math.max(n,1);
  const y=(v:number)=>H-P-(v/max)*(H-P*2),x=(i:number)=>P+step*i+step/2;
  return <figure className="nv-card"><figcaption>{b.title}</figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={b.title}>
      {b.kind==='bar'?b.values.map((v,i)=><rect key={i} x={x(i)-step*.3} y={y(v)} width={step*.6} height={H-P-y(v)} rx="4" fill="var(--nv-primary)"/>)
        :<><polyline fill="none" stroke="var(--nv-primary)" strokeWidth="2.5" points={b.values.map((v,i)=>`${x(i)},${y(v)}`).join(' ')}/>{b.values.map((v,i)=><circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill="var(--nv-primary)"/>)}</>}
      {b.labels.map((l,i)=><text key={i} x={x(i)} y={H-4} textAnchor="middle" fontSize="9" fill="var(--nv-muted)">{l}</text>)}
    </svg></figure>;
}
export function Blocks({blocks,adapter,onResult,onOpen}:{blocks:Block[];adapter:NovaAdapter;onResult:(b:Block)=>void;onOpen?:(b:Extract<Block,{type:'artifact'}>)=>void}){
  const [busy,setBusy]=useState<string|null>(null);
  return <>{blocks.map((b,i)=>{
    if(b.type==='kpis')return <div className="nv-kpis" key={i}>{b.items.map(k=><div className="nv-card" key={k.label}><small>{k.label}</small><b>{k.value}</b>{k.delta&&<em className={k.tone}>{k.delta}</em>}</div>)}</div>;
    if(b.type==='chart')return <Chart key={i} b={b}/>;
    if(b.type==='table')return <div className="nv-card nv-scroll" key={i}>{b.title&&<p><b>{b.title}</b></p>}<table><thead><tr>{b.columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{b.rows.map((r,a)=><tr key={a}>{r.map((c,k)=><td key={k}>{c}</td>)}</tr>)}</tbody></table></div>;
    if(b.type==='artifact')return <button key={i} className="nv-card nv-art" onClick={()=>onOpen?.(b)}><b>{b.title}</b><small>{b.kind} · tap to open</small></button>;
    if(b.type==='status')return <div key={i} className={`nv-status ${b.ok?'ok':'bad'}`} role="status">{b.ok?'Done: ':'Failed: '}{b.text}</div>;
    return <div className="nv-card nv-confirm" key={i}><b>{b.title}</b>{b.sensitive&&<small>Sensitive action. Needs your approval.</small>}
      <dl>{b.summary.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="nv-row"><button className="nv-btn" disabled={busy===b.id} onClick={async()=>{setBusy(b.id);try{const r=await adapter.confirm(b.id,true);onResult({type:'status',ok:r.ok,text:r.text});}catch(e){onResult({type:'status',ok:false,text:String((e as Error).message||e)});}setBusy(null);}}>Confirm</button>
      <button className="nv-btn ghost" disabled={busy===b.id} onClick={()=>adapter.confirm(b.id,false).then(r=>onResult({type:'status',ok:true,text:r.text}))}>Cancel</button></div></div>;
  })}</>;
}