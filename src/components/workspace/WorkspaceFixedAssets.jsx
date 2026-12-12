import {useEffect,useState} from "react";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";

export default function WorkspaceFixedAssets({workspaceId,month}) {
  const [assets,setAssets]=useState(null);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    if(!workspaceId)return;
    const controller=new AbortController();
    supabase.from("workspace_fixed_assets").select("id,name,starts_on,cost,residual,useful_months")
      .eq("workspace_id",workspaceId).order("name").limit(200).abortSignal(controller.signal).then(({data,error})=>{
        if(controller.signal.aborted)return;
        if(error)setError("Fixed assets could not load.");
        else setAssets(data||[]);
      });
    return ()=>controller.abort();
  },[workspaceId,revision]);
  async function act(action,id,values) {
    setBusy(true);setError("");setNotice("");
    try {
      const {data,error}=await supabase.rpc("main_workspace_fixed_asset",{w:workspaceId,action,p_asset:id,p_values:values});
      if(error || !data?.ok)throw Error(error?.message || data?.reason || "Could not save.");
      setNotice(action==="register"?"Asset registered.":action==="preview"?"Depreciation this month: "+data.amount:"Draft saved. Review journal "+data.entry_number+" in Books.");
      if(action==="register")refresh(n=>n+1);
    }catch(issue){setError(issue.message);}finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-2xl border bg-purple-50/40 p-4 shadow-sm">
    <h2 className="font-semibold">Fixed assets</h2>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <details><summary>Register an asset from Books</summary>
      <form className="grid gap-2 sm:grid-cols-2" onSubmit={event=>{event.preventDefault();act("register",crypto.randomUUID(),Object.fromEntries(new FormData(event.currentTarget)));}}>
        {[["name","Asset name","text"],["entry","Posted acquisition journal ID","text"],["starts_on","First day of first depreciation month","date"],["cost","Acquisition cost","number"],["residual","Residual value","number"],["months","Useful life in months","number"],["expense","Depreciation expense account ID","text"],["accumulated","Accumulated depreciation account ID","text"]].map(([name,label,type])=><label key={name}>{label}<input className="block w-full rounded-xl border bg-white p-2" name={name} type={type} step={type==="number"?"any":undefined} required/></label>)}
        <Button className="rounded-xl bg-[#123BB0]" disabled={busy}>Register asset</Button>
      </form>
    </details>
    <p className="text-sm">Straight-line depreciation spreads cost less residual value over the useful months. Review each draft in Books before posting.</p>
    {assets===null&&!error?<p role="status">Loading fixed assets…</p>:assets?.length===0?<p>No assets registered yet.</p>:assets?.map(asset=><article className="rounded-2xl border bg-white p-3" key={asset.id}>
      <p>{asset.name} · {asset.cost} less {asset.residual} over {asset.useful_months} months</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button className="rounded-xl" variant="outline" disabled={busy} onClick={()=>act("preview",asset.id,{period:month+"-01"})}>Preview for {month}</Button>
        <Button className="rounded-xl bg-[#123BB0]" disabled={busy} onClick={()=>act("draft",asset.id,{period:month+"-01"})}>Create depreciation draft</Button>
      </div>
    </article>)}
  </section>;
}
