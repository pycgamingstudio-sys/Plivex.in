import type {Block,NovaAdapter} from './types';
import {Blocks} from './blocks';
const QUICK=[{label:'Create invoice',prompt:'Naya invoice banana hai'},{label:'Add expense',prompt:'Ek expense add karna hai'},{label:'Receive stock',prompt:'Stock receive karna hai'}];
type P={overview:Block[]|null;err:string;onRetry:()=>void;userName?:string;chip?:string;adapter:NovaAdapter;onAsk:(p:string)=>void;onResult:(b:Block)=>void;onOpen:(a:Extract<Block,{type:'artifact'}>)=>void};
export default function NovaHome({overview,err,onRetry,userName,chip,adapter,onAsk,onResult,onOpen}:P){
  const h=new Date().getHours();const greet=h<12?'Good morning':h<17?'Good afternoon':'Good evening';
  return <div className="nvh">
    <div className="nvh-top"><span className="nvh-av" aria-hidden>N</span><div><h2>{greet}{userName?', '+userName:''}</h2><p>Here is how your business looks right now.</p></div></div>
    {chip&&<span className="nvh-chip">{chip}</span>}
    {err?<div className="nv-status bad">Could not load your numbers. <button className="nv-link" onClick={onRetry}>Retry</button></div>
     :!overview?<div className="nvh-skel" aria-label="Loading"><i/><i/><i/><i/></div>
     :overview.length?<Blocks blocks={overview} adapter={adapter} onResult={onResult} onOpen={onOpen} onAsk={onAsk}/>
     :<p className="nv-empty">No business data yet. Create your first invoice and Nova will start tracking it.</p>}
    <small className="nv-cap">Quick actions</small>
    <div className="nvh-quick">{QUICK.map(q=><button key={q.label} onClick={()=>onAsk(q.prompt)}><b>+</b> {q.label}</button>)}</div>
  </div>;
}
