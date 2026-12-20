import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { useRole } from "@/lib/roles"
import { supabase } from "@/api/backendClient"
import { ActionButton } from "@/components/ui/Experience"

const types={
 task:["workspace_tasks","title","/workspace/tasks","task"],
 ticket:["workspace_support_tickets","subject","/workspace/support","ticket"],
 invoice:["invoices","number","/workspace/sales","invoice"]
}
const formats={"application/pdf":"pdf","image/jpeg":"jpg","image/png":"png"}
export function ExtrasPicker({workspace,files,record,choose,enabled}) {
 const {canAccessRoute,canAccessTab}=useRole()
 const [options,set]=useState([])
 const [error,warn]=useState("")
 const kind=record?.kind
 useEffect(()=>{
   set([]);warn("")
   if(!kind)return
   let live=true
   const [table,column]=types[kind]
   supabase.from(table).select("id,"+column).eq("workspace_id",workspace).order("created_at",{ascending:false}).limit(50)
     .then(({data,error})=>{if(live){if(error)warn("Records unavailable");else set(data||[])}})
   return ()=>{live=false}
 },[kind,workspace])
 return <details className="space-y-2 text-sm"><summary className="cursor-pointer py-3">Attachment or record</summary>
   <label className="block">PNG, JPEG or PDF · 1 MB max<input ref={files} type="file" accept="image/png,image/jpeg,application/pdf" className="block w-full py-2"/></label>
   {enabled && <><select aria-label="Record type" className="min-h-11 w-full rounded-xl border bg-background" value={kind||""} onChange={e=>choose({kind:e.target.value})}>
     <option value="">No linked record</option>
     {Object.keys(types).filter(k=>k==="invoice"?canAccessTab("sales"):canAccessRoute(types[k][2])).map(k=><option key={k}>{k}</option>)}
   </select>
   {kind && <select className="min-h-11 w-full rounded-xl border bg-background" aria-label="Recent record" value={record?.id||""} onChange={e=>choose({kind,id:e.target.value})}>
    <option value="">Choose a recent record</option>{options.map(v=><option key={v.id} value={v.id}>{v[types[kind][1]]}</option>)}
   </select>}</>}
   {error && <p role="alert">{error}</p>}
 </details>
}
export async function attach(mid,file,record) {
 if (file) {
   const encoded=await new Promise((resolve,reject)=>{
     const reader=new FileReader()
     reader.onerror=()=>reject(new Error("Could not open file"))
     reader.onload=()=>resolve(String(reader.result).split(",")[1])
     reader.readAsDataURL(file)
   })
   const {error}=await supabase.rpc("chat_attach",{mid,format_in:file.type,encoded})
   if(error)throw new Error("Text sent. Attachment failed. Retry without changing the text.")
 }
 if(record?.id){
   const {error}=await supabase.from("chat_record_cards").insert({message_id:mid,kind:record.kind,record_id:record.id})
   if(error && error.code!=="23505")throw new Error("Text sent. Record could not be shared. Check access.")
 }
}
export function ChatExtras({media,card}){
 const {canAccessRoute,canAccessTab}=useRole()
 async function download(){
   const {data,error}=await supabase.rpc("chat_download",{mid:media.message_id})
   if(error||!data)throw new Error("File unavailable")
   const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
   const a=document.createElement("a")
   a.href=URL.createObjectURL(new Blob([bytes],{type:"application/octet-stream"}))
   a.download="attachment."+formats[media.mime]
   a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 const target=types[card?.kind]
 return <div className="flex flex-wrap items-center gap-2">
   {media && <ActionButton primary={false} className="border text-sm" run={download}>Download {formats[media.mime]} · {Math.ceil(media.size_bytes/1024)} KB</ActionButton>}
   {target && (card.kind==="invoice"?canAccessTab("sales"):canAccessRoute(target[2])) &&
    <Link className="rounded-xl border p-3 text-sm font-semibold" to={target[2]+"?"+target[3]+"="+encodeURIComponent(card.record_id)}>Open {card.kind}</Link>}
 </div>
}
