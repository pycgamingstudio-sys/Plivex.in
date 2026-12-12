import {useEffect,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useAuth} from "@/lib/AuthContext";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";
import {readImportFile,suggestMapping} from "./file.mjs";

const fields={clients:["name","company","email","phone","gstin","address"],stock:["name","sku","unit","price","quantity"]};
const box="space-y-3 rounded-xl border bg-white p-4";
const field="rounded border p-2";

export function ImportCard(){
  return <section className={box}><h2>Data imports</h2><Link to="/workspace/import" className="text-violet-700 underline">Open import batches</Link></section>;
}
export default function WorkspaceImport(){
  const {user}=useAuth(), workspace=user?.workspace_id;
  const [params]=useSearchParams(), selected=params.get("batch");
  const [target,setTarget]=useState("clients"),[name,setName]=useState(""),[sheet,setSheet]=useState([]),[map,setMap]=useState({});
  const [batch,setBatch]=useState(null),[batches,setBatches]=useState(null),[version,refresh]=useState(0);
  const [pending,setPending]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [headers=[],...rows]=sheet;
  useEffect(()=>{
    if(!workspace)return;let live=true;
    supabase.from("workspace_import_batches").select("id,name,status,target").eq("workspace_id",workspace).order("created_at",{ascending:false}).limit(40)
      .then(({data,error})=>{if(live){setBatches(data||[]);if(error)setError("Could not load import batches.");}});
    return()=>{live=false;};
  },[workspace,version]);
  async function load(file){
    if(!file)return;setError("");setNotice("");setBatch(null);setSheet([]);setPending(true);
    try{
      const results=await readImportFile(file);
      if(results.length<2 || results.length>251 || results[0].length>64)throw new Error("Use a header and between 1 and 250 records, with up to 64 columns.");
      setName(file.name.slice(0,180));setSheet(results);setMap(suggestMapping(results[0],fields[target]));
    }catch(e){setError(e.message);}finally{setPending(false);}
  }
  async function run(cmd,id){
    setPending(true);setError("");setNotice("");
    try{
      const input={w:workspace,cmd,batch_id:id};
      if(cmd==="preview"){
        const selected=Object.values(map).filter(Boolean);
        if(!selected.includes("name") || new Set(selected).size!==selected.length)throw new Error("Map Name and use each field only once.");
        Object.assign(input,{file_name:name,resource:target,rows_in:rows.map(row=>Object.fromEntries(Object.entries(map).filter(([,key])=>key).map(([i,key])=>[key,row[i]||""]).filter(([,v])=>v!=="")))});
      }
      const {data,error}=await supabase.rpc("main_workspace_import",input);
      if(error || !data?.ok)throw new Error(error?.message||"Could not save the import.");
      setBatch(cmd==="preview"?id:null);refresh(n=>n+1);setNotice(cmd==="preview"?data.count+" rows passed the dry run.":cmd==="apply"?data.count+" rows imported.":cmd==="request_rollback"?"Rollback sent for independent approval.":cmd==="rollback"?"Batch rolled back.":"Preview discarded.");
    }catch(e){setError(e.message);}finally{setPending(false);}
  }
  return <main className="mx-auto max-w-3xl space-y-4 p-4"><h1 className="text-2xl font-bold">Import data</h1>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <section className={box}><label className="block">Import into <select className={field} value={target} onChange={e=>{setTarget(e.target.value);setMap(suggestMapping(headers,fields[e.target.value]));setBatch(null);}}>
      <option value="clients">Customers</option><option value="stock">Products</option></select></label>
    <label className="block">CSV or Excel file <input type="file" disabled={pending || !batches} accept=".csv,.tsv,.xlsx" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";void load(file);}}/></label>
    {headers.length>0&&<><h2>Map columns</h2>{headers.map((h,i)=><label key={i} className="flex items-center justify-between gap-3">{h} <select className={field} value={map[i]||""} onChange={e=>{setBatch(null);setMap({...map,[i]:e.target.value});}}>
      <option value="">Skip</option>{fields[target].map(f=><option key={f}>{f}</option>)}</select></label>)}
    <p>Preview of {rows.length} rows</p><div className="overflow-auto"><table><tbody>{rows.slice(0,5).map((row,i)=><tr key={i}>{headers.map((_,j)=><td className="p-1" key={j}>{row[j]}</td>)}</tr>)}</tbody></table></div>
    <Button disabled={pending} onClick={()=>run("preview",crypto.randomUUID())}>Run dry run</Button>
    {batch&&<Button className="ml-2" disabled={pending} onClick={()=>run("apply",batch)}>Import new records</Button>}</>}
    </section>
    <section className={box}><h2>Import history</h2>{!batches?<p>Loading…</p>:!batches.length?<p>No batches yet.</p>:batches.filter(item=>!selected||item.id===selected).map(item=><p key={item.id}>{item.name} · {item.status}
      {item.status==="applied"&&<Button disabled={pending} variant="outline" onClick={()=>run("request_rollback",item.id)}>Request rollback approval</Button>}
      {item.status==="rollback_pending"&&<Button disabled={pending} variant="outline" onClick={()=>run("rollback",item.id)}>Apply approved rollback</Button>}
      {item.status==="preview"&&<Button className="ml-2" disabled={pending} variant="outline" onClick={()=>run("discard",item.id)}>Discard preview</Button>}</p>)}</section>
  </main>;
}
