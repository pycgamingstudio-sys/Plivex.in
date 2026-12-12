import {useEffect,useState} from "react";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";

export default function NovaBudget({workspaceId}){
  const [limit,setLimit]=useState("");
  const [status,setStatus]=useState(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!workspaceId)return;let live=true;
    supabase.rpc("main_workspace_nova_budget",{w:workspaceId}).then(({data,error})=>{
      if(!live)return;
      if(error)setError("Nova budget is unavailable.");
      else {setLimit(data?.daily_tokens??"");setStatus(data);}
    });
    return()=>{live=false;};
  },[workspaceId]);
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={async e=>{
    e.preventDefault();setBusy(true);setError("");
    try{
      const {data,error}=await supabase.rpc("main_workspace_nova_budget",{w:workspaceId,daily_tokens:limit===""?null:Number(limit),save:true});
      if(error || !data)throw new Error("Could not save the budget.");
      setStatus(data);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }}>
    <h2 className="font-semibold">Nova model budget</h2>
    <label className="block">Daily estimated tokens <input className="ml-2 rounded border p-2" type="number" min={1000} max={100000000} value={limit} onChange={e=>setLimit(e.target.value)}/></label>
    <p className="text-sm">Leave blank to use the existing usage limits. The daily budget resets at midnight UTC.</p>
    {error&&<p role="alert">{error}</p>}
    {status&&<p role="status">{status.reserved} estimated tokens reserved today.</p>}
    <Button disabled={busy||!status}>Save Nova budget</Button>
  </form>;
}
