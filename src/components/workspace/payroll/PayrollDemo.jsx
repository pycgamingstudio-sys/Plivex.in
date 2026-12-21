import {useEffect,useState} from "react";
import {supabase} from "@/api/backendClient";
import {Component} from "./ReviewedPayroll";

const button="min-h-11 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white disabled:opacity-60";
export default function PayrollDemo({workspace}) {
  const [spec,setSpec]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(spec?.state!=="active")return;
    const timer=setTimeout(()=>setSpec({...spec,state:"expired",totals:null}),Math.max(0,Date.parse(spec.expiresAt)-Date.now()));
    return ()=>clearTimeout(timer);
  },[spec]);
  async function request(operation,inputs={}){
    if(busy)return;
    setBusy(true);setError("");
    try{
      const {data,error}=await supabase.rpc("workspace_payroll_demo",{w:workspace,operation,inputs});
      if(error)throw error;
      setSpec(data);
    }catch(e){
      if(e.message==="DEMO_INACTIVE")setSpec({state:"expired"});
      else setError(e.message==="WORKSPACE_ADMIN_REQUIRED"?"Ask the workspace admin to try payroll.":operation==="preview"?"Check the amounts and rates. Deductions cannot exceed gross pay.":"Unable to load the demo. Try again.");
    }finally{setBusy(false)}
  }
  function calculate(e){
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    const inputs={currency:spec.currency,gross:fields.get("gross")};
    for(const side of ["employee","employer"]){
      inputs[side]={};
      for(const name of spec[side])inputs[side][name]=Object.fromEntries(
        ["amount","base","percent"].map(k=>[k,fields.get(side+"/"+name+"/"+k)??"0"]));
    }
    void request("preview",inputs);
  }
  return <section className="space-y-3 rounded-2xl border border-blue-100 bg-white p-4 text-sm text-slate-800">
    <h3 className="text-lg font-bold">Payroll · Free 10-day demo</h3>
    {!spec && <button type="button" className={button} disabled={busy} onClick={()=>request("status")}>Explore payroll demo</button>}
    {spec?.state==="eligible" && <>
      <p>Try a sample payslip once per workspace. No card, automatic charges or changes to your plan. The timer starts when you activate.</p>
      <button type="button" disabled={busy} className={button} onClick={()=>request("activate")}>Start free 10-day demo</button>
    </>}
    {spec?.state==="expired"&&<p>Demo ended. Payroll is included in Business and Enterprise.</p>}
    {spec?.state==="active" && <>
      <p>{spec.country} · Ends {new Date(spec.expiresAt).toLocaleString()}. Use sample amounts. No automatic tax assessment, salary payment or posting to Books.</p>
      <form className="space-y-3" onSubmit={calculate} onChange={()=>{if(spec.totals)setSpec({...spec,totals:null})}}>
        <fieldset disabled={busy}>
          <label>Monthly gross ({spec.currency})<input required name="gross" className="block min-h-11 w-full rounded-lg border px-2" type="number" min="0.01" step="0.01"/></label>
          {["employee","employer"].map(side=><fieldset key={side} className="mt-4">
            <legend className="font-semibold">{side==="employee"?"Employee deductions":"Employer contributions"}</legend>
            {spec[side].map(name=><Component key={name} name={name} side={side} demo/>)}
          </fieldset>)}
        </fieldset>
        <button className={button} disabled={busy}>Preview sample payslip</button>
      </form>
      {spec.totals&&<div role="status" className="rounded-xl bg-blue-50 p-4">
        <h4 className="font-bold">Sample payslip · {spec.currency}</h4>
        <p>Gross {spec.totals.gross} · Deductions {spec.totals.deductions}</p>
        <strong>Take-home pay {spec.totals.net}</strong>
        <p>Employer contributions {spec.totals.employer}</p>
      </div>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
