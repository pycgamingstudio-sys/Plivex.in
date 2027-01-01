import {OwnerTools} from "./OwnerTools";
import type {ReactNode} from 'react';
import {CalendarDays,ListChecks,MessagesSquare,ArrowUpRight,FilePlus2,PackagePlus,ReceiptText} from 'lucide-react';
import type {Block,NovaAdapter} from './types';
import {Blocks} from './blocks';

const QUICK=[
  {label:'Create invoice',detail:'Bill a customer',prompt:'Naya invoice banana hai',Icon:FilePlus2},
  {label:'Record expense',detail:'Track money going out',prompt:'Ek expense add karna hai',Icon:ReceiptText},
  {label:'Receive stock',detail:'Update inventory',prompt:'Stock receive karna hai',Icon:PackagePlus},
  {label:'Morning owner brief',detail:'Collections, sales and stock',prompt:'Morning owner brief',Icon:ListChecks},
  {label:'Invoice due calendar',detail:'Next 7, 30 and 90 days',prompt:'Invoice due calendar',Icon:CalendarDays},
  {label:'Resume from WhatsApp',detail:'Last supported report · 15 min',prompt:'Resume WhatsApp report',Icon:MessagesSquare},
];
type P={overview:Block[]|null;err:string;onRetry:()=>void;userName?:string;chip?:string;adapter:NovaAdapter;onAsk:(p:string)=>void;onResult:(b:Block)=>void;onOpen:(a:Extract<Block,{type:'artifact'}>)=>void;onConfirmed?:(id:string)=>void;extra?:ReactNode};

/** Manager-style workspace landing page. All business figures remain sourced by the overview adapter. */
export default function NovaHome({overview,err,onRetry,userName,chip,adapter,onAsk,onResult,onOpen,onConfirmed,extra}:P){
  const now=new Date();
  const h=now.getHours();
  const greet=h<12?'Good morning':h<17?'Good afternoon':'Good evening';
  const date=now.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const state=err?'Connection issue':overview?'Live workspace':'Connecting to workspace';

  return <div className="nvh">
    <header className="nvh-hero">
      <div className="nvh-hero-copy">
        <span className="nvh-eyebrow">PLIVEX · BUSINESS MANAGEMENT</span>
        <h1>{greet}{userName?', '+userName:''}</h1>
        <p>{date}</p>
      </div>
      <div className="nvh-hero-meta">
        <span className={'nvh-live '+(err?'is-error':overview?'is-live':'is-loading')}><i/>{state}</span>
        {chip&&<span className="nvh-chip">{chip}</span>}
      </div>
    </header>

    <section className="nvh-section" aria-labelledby="nvh-overview-title">
      <div className="nvh-section-head">
        <div><span className="nvh-eyebrow">WORKSPACE SNAPSHOT</span><h2 id="nvh-overview-title">Your business at a glance</h2></div>
        <span className="nvh-section-note">Verified workspace data</span>
      </div>
      {err
        ? <div className="nv-status bad" role="alert"><div><b>We couldn't load your business overview.</b><p>{err}</p></div><button className="nv-btn ghost" onClick={onRetry}>Try again</button></div>
        : !overview
          ? <div className="nvh-skel" aria-label="Loading business overview"><i/><i/><i/><i/></div>
          : overview.length
            ? <div className="nvh-blocks"><Blocks blocks={overview} adapter={adapter} onResult={onResult} onOpen={onOpen} onAsk={onAsk} onConfirmed={onConfirmed}/></div>
            : <div className="nv-card nvh-empty"><b>Your workspace is ready for its first numbers.</b><p>Create your first invoice and Nova will start tracking sales, collections and business activity here.</p><button className="nv-btn" onClick={()=>onAsk('Help me create my first invoice')}>Create first invoice <ArrowUpRight size={16}/></button></div>}
    </section>

    <section className="nvh-section" aria-label="Owner review">
      <div className="nvh-section-head"><div><span className="nvh-eyebrow">OWNER REVIEW</span><h2>What needs attention today?</h2></div></div>
      <p className="nv-muted">Check billing, collections, stock, open deals, tasks, tickets, renewals, imports and automation in one report.</p>
      <div className="nv-row" style={{flexWrap:"wrap",marginTop:10}}>
        <button className="nv-btn" onClick={()=>onAsk("Run owner review")}>Run owner review</button>
        <button className="nv-link" onClick={()=>onAsk("Pura business check karo")}>Hindi / Hinglish</button>
      </div>
    </section>
    <OwnerTools adapter={adapter} onAsk={onAsk}/>
    {extra}

    <section className="nvh-section nvh-actions-section" aria-labelledby="nvh-actions-title">
      <div className="nvh-section-head"><div><span className="nvh-eyebrow">GET THINGS DONE</span><h2 id="nvh-actions-title">What would you like to do?</h2></div></div>
      <div className="nvh-quick">
        {QUICK.map(({label,detail,prompt,Icon})=><button className="nv-action-card" key={label} onClick={()=>onAsk(prompt)}>
          <span className="nv-action-icon"><Icon size={19}/></span>
          <span className="nv-action-copy"><b>{label}</b><small>{detail}</small></span>
          <ArrowUpRight className="nv-action-arrow" size={18}/>
        </button>)}
      </div>
    </section>
  </div>;
}
