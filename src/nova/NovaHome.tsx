import type {ReactNode} from 'react';
import type {Block,NovaAdapter} from './types';
import {Blocks} from './blocks';
const QUICK=[{label:'Create invoice',prompt:'Naya invoice banana hai'},{label:'Add expense',prompt:'Ek expense add karna hai'},{label:'Receive stock',prompt:'Stock receive karna hai'}];
type P={overview:Block[]|null;err:string;onRetry:()=>void;userName?:string;chip?:string;adapter:NovaAdapter;onAsk:(p:string)=>void;onResult:(b:Block)=>void;onOpen:(a:Extract<Block,{type:'artifact'}>)=>void;extra?:ReactNode};
/** Nova's live manager home. All amounts and priorities come from verified workspace RPC data. */
export default function NovaHome({overview,err,onRetry,userName,chip,adapter,onAsk,onResult,onOpen,extra}:P){
  const now=new Date();const h=now.getHours();const greet=h<12?'Good morning':h<17?'Good afternoon':'Good evening';
  return <div className="nvh">
    <div className="nvh-top"><div><h2>{greet}{userName ? ', ' + userName : ''}</h2><p>{now.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long'})}</p></div>{chip&&<span className="nvh-chip">{chip}</span>}</div>
    {err?<div className="nv-status bad" role="alert">Could not load live business overview: {err} <button className="nv-link" onClick={onRetry}>Retry</button></div>
     :!overview?<div className="nvh-skel" aria-label="Loading"><i/><i/><i/><i/></div>
     :<div className="nvh-blocks"><Blocks blocks={overview} adapter={adapter} onResult={onResult} onOpen={onOpen} onAsk={onAsk}/></div>}
    {extra}
    <small className="nv-cap">Quick actions</small>
    <div className="nvh-quick">{QUICK.map(q=><button key={q.label} onClick={()=>onAsk(q.prompt)}><b>+</b> {q.label}</button>)}</div>
  </div>;
}
