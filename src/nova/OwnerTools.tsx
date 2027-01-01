import {AGTI_OFFICIAL_SOURCES} from "../global/tax/agti-source-registry.js";
import type {NovaAdapter} from "./types";

export function OwnerTools({adapter,onAsk}:{adapter:NovaAdapter;onAsk:(prompt:string)=>void}){
  const sources=AGTI_OFFICIAL_SOURCES.filter(source=>source.countryCode===adapter.countryCode);
  return <details className="nv-card">
    <summary style={{cursor:"pointer",padding:"8px 0"}}>More reviews and official sources</summary>
    <div className="nv-row" style={{flexWrap:"wrap",gap:12,padding:"12px 0"}}>
      {[["Growth experiment","Growth experiment"],["Sales pipeline","Summarize pipeline"],["Contract renewals","Flag expiring contracts"],["Payroll checks","Payroll review"],["Cash scenarios","6-month cash flow forecast"]].map(([label,input])=>
        <button className="nv-link" key={label} onClick={()=>onAsk(input)}>{label}</button>)}
    </div>
    {sources.length>0&&<><b>Official sources · {adapter.countryCode}</b>
      <p>Check the jurisdiction and effective date for your transaction. Links do not confirm that a rule applies.</p>
      {sources.map(source=><p key={source.key}><a className="nv-link" href={source.url} target="_blank" rel="noopener noreferrer">{source.authority} ↗</a><br/><small>{source.coverage}</small></p>)}</>}
  </details>;
}
