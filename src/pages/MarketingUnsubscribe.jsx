import {useState} from "react";
import {useParams} from "react-router-dom";
import {supabase} from "@/api/backendClient";
export default function MarketingUnsubscribe(){
  const {token}=useParams();const [state,setState]=useState("ready");
  return <main className="mx-auto max-w-sm space-y-4 p-5"><h1 className="text-xl font-bold">Unsubscribe from marketing</h1>
    {state==="saved"?<p role="status">Your unsubscribe request has been saved.</p>:<>
      <p>Stop marketing messages from this business on this channel.</p>
      {state==="error" && <p role="alert">Could not verify this link. Try again.</p>}
      <button className="rounded bg-violet-700 px-4 py-2 text-white" disabled={state==="busy"} onClick={async()=>{
        setState("busy");try{const {data,error}=await supabase.functions.invoke("workspace-platform",{body:{action:"marketing.unsubscribe",token}});setState(!error && data?.ok?"saved":"error");}catch{setState("error");}
      }}>{state==="busy"?"Saving…":"Unsubscribe"}</button></>}</main>;
}
