import {useState} from "react";
import {supabase} from "@/api/backendClient";

export default function IndiaSandbox(){
  const [busy,setBusy]=useState(false);
  const [results,setResults]=useState({});
  async function run(action){
    if(busy)return;
    setBusy(true);
    try{
      const {data,error}=await supabase.functions.invoke("workspace-india-compliance",{body:{qa:true,action}});
      if(error||data?.test!==true||!data?.ok){
        const detail=await error?.context?.clone?.().json().catch(()=>null);
        throw new Error(detail?.error==="WORKSPACE_MEMBERSHIP_REQUIRED"?"An active India QA admin membership is required.":detail?.error||"Sandbox unavailable.");
      }
      setResults(previous=>({...previous,[action]:"Passed · "+(data.reference||data.sample)}));
    }catch(error){
      setResults(previous=>({...previous,[action]:error.message}));
    }finally{setBusy(false)}
  }
  return <main className="mx-auto max-w-2xl space-y-4 p-5">
    <p className="text-sm font-semibold text-blue-700">India · INR · Test only</p>
    <h1 className="text-2xl font-bold">Plivex India QA</h1>
    <p>These checks use sample records in a separate test workspace. No customer data is sent. Nothing is filed.</p>
    {Object.entries({test_lookup:"Check sample GSTIN",test_einvoice:"Test e-invoice",test_eway:"Test e-way bill"}).map(([action,label])=>
      <section key={action} className="space-y-2 rounded-xl border bg-white p-4">
        <button disabled={busy} onClick={()=>run(action)} className="min-h-11 rounded-lg bg-blue-700 px-4 text-white disabled:opacity-50">{label}</button>
        <p role="status" className="break-all text-sm">{results[action]}</p>
      </section>)}
    {busy&&<p role="status">Checking the provider…</p>}
  </main>;
}
