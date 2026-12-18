import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/api/backendClient";
import { formatMinorCurrency } from "@/global/money/format-minor-currency";

const currencies = ["INR","USD","GBP","AED","CAD","AUD","SGD"];
const field = "block min-h-11 w-full rounded-xl border px-3";
const action = "min-h-11 rounded-xl border px-3 font-semibold text-[#123BB0] disabled:opacity-50";
const panel = "space-y-3 rounded-2xl border bg-blue-50/40 p-4 text-sm";
const today = () => new Date().toISOString().slice(0,10);
const moneyMinor = (value, currencyCode) => {
  const [whole, fraction = ""] = String(value).split(".");
  const extra = Number(fraction[0] || 0) >= 5 ? (whole.startsWith("-") ? -1n : 1n) : 0n;
  return formatMinorCurrency(BigInt(whole) + extra, {currencyCode,locale:"en"});
};
const money = (value, currencyCode) => {
  const [whole, fraction = ""] = String(value).split(".");
  return moneyMinor(`${whole}${fraction.padEnd(2,"0").slice(0,2)}.${fraction.slice(2)}`,currencyCode);
};

async function finance(action, operation, input = {}) {
  const {data,error} = await supabase.functions.invoke("workspace-platform", {body:{action,operation,input}});
  if (error || !data?.ok) throw new Error(data?.reason?.replaceAll("_"," ") || error?.message || "Finance review unavailable");
  return data;
}

function evidenceFile(filename, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const a = document.createElement("a"); a.href=url; a.download=filename; a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function WorkspacePublicLedgerAllocation({ currency = "INR", mayEliminate = false }) {
  const [period,setPeriod] = useState({from:today().slice(0,8)+"01",to:today(),presentation:currency});
  const [report,setReport] = useState(null);
  const [selected,setSelected] = useState({journal_id:"",entity_id:"",reason:""});
  const [pair,setPair] = useState({first_journal:"",first_line:"",second_journal:"",second_line:"",reference:""});
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const run = async (event,operation) => {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      if(operation === "eliminate") {
        await finance("finance.entity_allocation","eliminate",{...period,...pair});
        setPair({first_journal:"",first_line:"",second_journal:"",second_line:"",reference:""});
      }
      if (operation === "allocate") {
        const prior = report.journals.find(journal=>journal.id===selected.journal_id)?.allocation_id;
        await finance("finance.entity_allocation",prior?"reallocate":"allocate",{...selected,prior_allocation_id:prior});
        setSelected({journal_id:"",entity_id:"",reason:""});
      }
      setReport(await finance("finance.entity_allocation","report",period));
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  };
  return <section className={panel} aria-label="Main Workspace entity allocations">
    <h3 className="font-semibold">Main Workspace journal allocation and currency report</h3>
    <p>Assign posted Main Workspace journals to legal entities. This report uses the Main Workspace ledger and keeps the linked ledger report below separate so overlapping entries are not counted twice.</p>
    <form className="grid gap-2 sm:grid-cols-4" onSubmit={event=>run(event,"report")}>
      {[["from","Journal period from"],["to","Journal period through"]].map(([key,label])=><label key={key}>{label}<input required type="date" className={field} value={period[key]} onChange={event=>{setPeriod({...period,[key]:event.target.value});setReport(null);}} /></label>)}
      <label>Presentation currency<select className={field} value={period.presentation} onChange={event=>{setPeriod({...period,presentation:event.target.value});setReport(null);}}>{currencies.map(code=><option key={code}>{code}</option>)}</select></label>
      <button className={action+" self-end"} disabled={busy}>{busy ? "Working…" : "Run translation report"}</button>
    </form>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {report && <>
      <p>{report.formula}</p>
      {!report.complete && <p role="status">Totals withheld · {report.missing_allocations} journal(s) unallocated · {report.missing_rates} journal(s) missing a rate.</p>}
      {report.journals.length>0 && <form className="grid gap-2 sm:grid-cols-2" onSubmit={event=>run(event,"allocate")}>
        <label>Posted journal<select required className={field} value={selected.journal_id} onChange={event=>setSelected({...selected,journal_id:event.target.value})}><option value="">Choose journal</option>
          {report.journals.map(j=><option key={j.id} value={j.id}>{j.entry_number} · {j.currency_code} · {j.legal_name || "Unallocated"}</option>)}
        </select></label>
        <label>Legal entity<select className={field} required value={selected.entity_id} onChange={event=>setSelected({...selected,entity_id:event.target.value})}><option value="">Choose entity</option>
          {report.entities.map(entity=><option key={entity.id} value={entity.id}>{entity.name}</option>)}
        </select></label>
        <label>Allocation reason<input className={field} minLength={5} maxLength={500} required value={selected.reason} onChange={event=>setSelected({...selected,reason:event.target.value})}/></label>
        <button disabled={busy} className={action+" self-end"}>Save entity allocation</button>
      </form>}
      {mayEliminate && report.complete && report.journals.length>1 && <details className="rounded-xl bg-white p-2"><summary>Review a dedicated intercompany pair</summary>
        <p>Choose two posted journals from different entities and their opposing journal lines. The selected currency amounts must offset after applying the dated closing rates.</p>
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={event=>run(event,"eliminate")}>
          {["first","second"].map(side=><div key={side}>
            <label>{side==="first"?"First journal":"Second journal"}<select required className={field} value={pair[`${side}_journal`]} onChange={event=>setPair({...pair,[`${side}_journal`]:event.target.value,[`${side}_line`]:""})}>
              <option value="">Choose journal</option>{report.journals.filter(j=>j.allocation_id).map(j=><option key={j.id} value={j.id}>{j.entry_number} · {j.legal_name} · {j.currency_code}</option>)}
            </select></label>
            <label>Opposing journal line<select required className={field} value={pair[`${side}_line`]} onChange={event=>setPair({...pair,[`${side}_line`]:event.target.value})}>
              <option value="">Choose line</option>{report.contributions.filter(line=>line.journal_id===pair[`${side}_journal`]).map(line=><option key={line.line_id} value={line.line_id}>
                {line.account_name} · Debit {line.debit} / Credit {line.credit}
              </option>)}
            </select></label>
          </div>)}
          <label>Intercompany reference<input required minLength={5} maxLength={250} className={field} value={pair.reference} onChange={event=>setPair({...pair,reference:event.target.value})}/></label>
          <button className={action+" self-end"} disabled={busy}>Approve elimination for this close</button>
        </form>
      </details>}
      {report.eliminations?.map(e=><p key={e.id}>{e.reference} · {e.current_pair?"Eliminated from consolidated totals":"Rates or allocations changed. Pair retained in totals."}</p>)}
      <details className="rounded-xl bg-white p-2"><summary>Rates, source journals and allocations</summary>
        {report.journals.map(j=><p key={j.id}>{j.entry_number} · {j.legal_name || "Unallocated"} · {j.currency_code} → {report.currency} · {j.rate != null ? `${j.rate} (${j.rate_date}, ${j.rate_source})` : "Rate missing"}</p>)}
      </details>
      {report.accounts.map(a=><p key={`${a.code}:${a.account_name}`}>{a.code} · {a.account_name} · Debit {money(a.debit,report.currency)} · Credit {money(a.credit,report.currency)}</p>)}
      {report.entities_accounts?.length>0 && <details className="rounded-xl bg-white p-2"><summary>Translated balances by entity</summary>
        {report.entities_accounts.map(a=><p key={`${a.legal_entity_id}:${a.code}:${a.account_name}`}>{a.legal_name} · {a.code} · {a.account_name} · Debit {money(a.debit,report.currency)} · Credit {money(a.credit,report.currency)}</p>)}
      </details>}
      <button type="button" className={action} onClick={()=>evidenceFile("Plivex-entity-ledger-evidence.json",report)}>Download line-by-line calculation</button>
    </>}
  </section>;
}

export function WorkspaceFxAssetClose() {
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState(null);
  const [opening,setOpening] = useState({journal_id:"",asset_account_id:"",asset_type:"receivable",reference:"",foreign_currency:"USD",foreign_minor:""});
  const [review,setReview] = useState({position_id:"",event_type:"close",event_date:today(),journal_id:"",foreign_minor:"",gain_account_id:"",loss_account_id:""});
  const load = async () => {
    const list = await finance("finance.fx_asset","list");
    if (![list.positions, list.events, list.accounts].every(Array.isArray)) {
      throw new Error("Could not load FX positions and accounts.");
    }
    return list;
  };
  useEffect(()=>{let mounted=true;load().then(value=>{if(mounted)setData(value);}).catch(problem=>{if(mounted)setError(problem.message);});return()=>{mounted=false;};},[]);
  const run = async (event,operation,input) => {
    event.preventDefault(); setBusy(true); setError(""); setResult(null);
    try {
      setResult(await finance("finance.fx_asset",operation,input));
      if(operation!=="preview") setData(await load());
    } catch(problem) { setError(problem.message); }
    finally { setBusy(false); }
  };
  const inputField = (group,update,key,label,props={}) => <label key={key}>{label}<input {...props} className={field} required value={group[key]} onChange={event=>{update({...group,[key]:event.target.value});setResult(null);}} /></label>;
  const accountField = (group,update,key,label,type,required = true) => <label>{label}<select className={field} required={required} value={group[key]} onChange={event=>update({...group,[key]:event.target.value})}><option value="">Choose account</option>
    {data?.accounts?.filter(a=>a.type===type).map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
  </select></label>;
  return <section className={panel} aria-label="FX close for cash and receivables">
    <h3 className="font-semibold">Cash and receivable foreign-currency close</h3>
    <p>Use a posted functional-currency journal and its foreign-currency evidence. Review the dated rate before approving and posting an adjustment.</p>
    {error&&<p role="alert" className="text-red-800">{error}</p>}
    {!data&&!error&&<p role="status">Loading positions…</p>}
    {data&&<>
      <details className="rounded-xl bg-white p-2"><summary>Register a foreign asset</summary>
        <form className="grid gap-2 pt-2 sm:grid-cols-2" onSubmit={event=>run(event,"open",opening)}>
          <label>Type<select className={field} value={opening.asset_type} onChange={event=>setOpening({...opening,asset_type:event.target.value})}><option value="receivable">Receivable</option><option value="cash">Cash</option></select></label>
          {inputField(opening,setOpening,"journal_id","Source posted journal ID")}
          {inputField(opening,setOpening,"reference","Bank statement or invoice reference",{minLength:3,maxLength:200})}
          {accountField(opening,setOpening,"asset_account_id","Asset account","asset")}
          <label>Foreign currency<select className={field} value={opening.foreign_currency} onChange={event=>setOpening({...opening,foreign_currency:event.target.value})}>{currencies.filter(c=>c!==data.base_currency).map(code=><option key={code}>{code}</option>)}</select></label>
          {inputField(opening,setOpening,"foreign_minor","Foreign amount in minor units",{type:"number",min:1,step:1})}
          <button className={action} disabled={busy}>Register posted asset</button>
        </form>
      </details>
      <form className="grid gap-2 sm:grid-cols-2" onSubmit={event=>run(event,"preview",review)}>
        <label>Position<select className={field} required value={review.position_id} onChange={event=>{setReview({...review,position_id:event.target.value});setResult(null);}}><option value="">Choose position</option>{data.positions.map(p=><option value={p.id} key={p.id}>{p.reference} · {p.asset_type} · {p.foreign_currency}</option>)}</select></label>
        <label>Event<select className={field} value={review.event_type} onChange={event=>{setReview({...review,event_type:event.target.value});setResult(null);}}><option value="close">Unrealized close</option><option value="settle">Realized settlement</option></select></label>
        {review.event_type==="close" ? inputField(review,setReview,"event_date","Closing date",{type:"date"}) : <>
          {inputField(review,setReview,"journal_id","Posted settlement journal ID")}
          {inputField(review,setReview,"foreign_minor","Settled foreign amount in minor units",{type:"number",min:1,step:1})}
        </>}
        <button className={action+" self-end"} disabled={busy}>Preview calculation</button>
        {result?.formula && !result.id && <>
          {Number(result.adjustment_minor)>0 && accountField(review,setReview,"gain_account_id","FX gain account","revenue",false)}
          {Number(result.adjustment_minor)<0 && accountField(review,setReview,"loss_account_id","FX loss account","expense",false)}
          <button className={action} disabled={busy || (Number(result.adjustment_minor)>0&&!review.gain_account_id) || (Number(result.adjustment_minor)<0&&!review.loss_account_id)}
            type="button" onClick={event=>run(event,"record",review)}>Record event and request any required journal approval</button>
        </>}
      </form>
      {result?.formula && <div className="rounded-xl bg-white p-3" role="status">
        <p>{result.formula}</p><p>Prior carrying {moneyMinor(result.prior_carrying_minor,result.base_currency)} · Adjustment {moneyMinor(result.adjustment_minor,result.base_currency)}</p>
        {result.rate&&<p>Rate {result.rate} · {result.rate_date} · {result.rate_source}</p>}
        {result.approval_request_id&&<p>Draft {result.adjustment_journal_id} · Review in <Link className="underline" to="/team-management">Workspace Approvals</Link> before posting in the journal register.</p>}
      </div>}
      {!!data.events.length && <details><summary>FX event and journal history</summary>{data.events.map(e=><p key={e.id}>{e.event_date} · {e.event_type} · {moneyMinor(e.snapshot.adjustment_minor,e.snapshot.base_currency)} · {e.journal_status} <button type="button" className="underline" onClick={()=>evidenceFile(`Plivex-FX-${e.event_date}.json`,e)}>Evidence</button></p>)}</details>}
    </>}
  </section>;
}
