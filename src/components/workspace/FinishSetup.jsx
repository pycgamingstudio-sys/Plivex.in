import { advanceGuide } from "@/lib/setupGuide.mjs"
import { useEffect, useState } from "react"
import { guidedInput } from "@/lib/guidedInvoice.mjs"
import { Link } from "react-router-dom"
import { getLang } from "@/lib/i18n"
import { checkpoint, milestone, restore } from "@/lib/setupProgress"
import { celebrate } from "@/lib/identity.mjs"
import { ActionButton } from "@/components/ui/Experience"
import { ROLES } from "@/lib/roles"
import { supabase } from "@/api/backendClient"

const steps = [
  ["profile","Logo, contact and address","लोगो, संपर्क और पता","/business-profile"],
  ["data","Bring your data","पुराना डेटा जोड़ें","/workspace/import"],
  ["invoice","Make a first invoice","पहला बिल बनाएँ","/invoice-builder"],
  ["payment","Payment details","भुगतान का तरीका","/business-profile"],
  ["team","Invite your accountant first","पहले अकाउंटेंट को बुलाएँ","/team-management"],
  ["intro","Meet Nova","नोवा से मिलें","/nova"]
]
const samples = [["Who owes me money?","किसका भुगतान बाकी है?"],["Which items are low?","कौन सा सामान कम है?"],["Show my sales this month","इस महीने की बिक्री दिखाओ"]]
const btn="inline-flex min-h-11 items-center rounded-xl border px-3 py-2 text-sm font-semibold"
export function WorkspaceProfile({user}) {
  const hi=getLang()==="hi"
  const [data,set]=useState(null)
  const [retry,refresh]=useState(0)
  useEffect(()=>{
    let live=true
    set(null)
    supabase.rpc("workspace_peer_directory").then(({data,error})=>{
      if(live)set(error || !data?.members ? false : data)
    },()=>{if(live)set(false)})
    return ()=>{live=false}
  },[user.id,user.workspace_id,retry])
  const admin=data?.members?.find(x=>x.id===data.owner)
  return <section className="my-4 space-y-2 rounded-2xl border p-3 text-sm">
    <h3 className="font-heading font-bold">{hi?"आपका कार्यक्षेत्र":"Your workspace"}</h3>
    {data?.logo && /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(data.logo) && <img src={data.logo} alt="" referrerPolicy="no-referrer" className="size-10 object-contain"/>}
    <strong>{data?.name || user.workspace_name}</strong>
    <p>{ROLES[user.role]?.label} · {ROLES[user.role]?.description}</p>
    {data===null && <div aria-label="Loading members" className="h-12 animate-pulse rounded-xl bg-muted"/>}
    {data===false && <button className={btn} onClick={()=>refresh(x=>x+1)}>{hi?"सूची नहीं मिली · दोबारा कोशिश करें":"Directory unavailable · Retry"}</button>}
    {data?.manager && <p>{hi?"मैनेजर":"Reports to"} {data.manager}</p>}
    {admin && <p className="break-words">Admin · {admin.name} · {admin.email}</p>}
    {admin && admin.id!==user.id && <Link className={btn} to={"/workspace/messages?peer="+encodeURIComponent(admin.id)}>{hi?"एडमिन को संदेश भेजें":"Message your admin"}</Link>}
    {data && <details><summary className="cursor-pointer py-2">{hi?"टीम":"Team"}</summary>{data.members.map(m=><p key={m.id} className="break-words py-1">{m.name} · {m.role} {["manager","admin"].includes(user.role) && m.email}</p>)}</details>}
  </section>
}
function FirstInvoice({user,tr}) {
  const [created,setCreated]=useState(false)
  const [sent,setSent]=useState(false)
  const [elapsed,time]=useState(null)
  useEffect(()=>{
    let live=true
    const scope=user.workspace_id
    Promise.all([
      supabase.from("workspace_setup_events").select("event,occurred_at").eq("user_id",user.id).eq("scope",scope).eq("step","invoice"),
      supabase.from("workspace_setup_progress").select("started_at").eq("user_id",user.id).eq("scope","new:primary").maybeSingle()
    ]).then(([events,progress])=>{
      if(!live || !events.data)return
      const start=Date.parse(progress.data?.started_at)
      const end=Date.parse(events.data.find(x=>x.event==="first_invoice_created")?.occurred_at)
      setSent(events.data.some(x=>x.event==="first_invoice_sent"))
      setCreated(Number.isFinite(end))
      if(end>=start)time(Math.floor((end-start)/1000))
    }).catch(()=>{})
    return ()=>{live=false}
  },[user.id,user.workspace_id])
  if(!created)return null
  return <div className="space-y-2 text-sm">
    {elapsed!==null && <p>{tr("From setup to first invoice","सेटअप से पहले बिल तक")} · {Math.floor(elapsed/60)}m {elapsed%60}s</p>}
    {sent?<p>{tr("Sent · confirmed by you","भेजा गया · आपकी पुष्टि")}</p>:
      <ActionButton className="border" run={async()=>{
        const {error}=await supabase.from("workspace_setup_events").upsert({scope:user.workspace_id,step:"invoice",event:"first_invoice_sent"},{onConflict:"user_id,scope,step,event",ignoreDuplicates:true})
        if(error)throw new Error(tr("Could not save confirmation","पुष्टि सेव नहीं हुई"))
        setSent(true)
        celebrate(user.workspace_id,tr("First invoice sent","पहला बिल भेजा गया"))
      }}>{tr("I confirm I sent my first invoice","मैंने पहला बिल भेज दिया है")}</ActionButton>}
  </div>
}
export default function FinishSetup({user,profile}) {
  return <Guide key={user.id+":"+user.workspace_id} user={user} profile={profile}/>
}
function Guide({user,profile}) {
  const hi=getLang()==="hi"
  const tr=(en,second)=>hi?second:en
  const staff=user.role!=="admin"
  const scope="guide:"+user.workspace_id
  const [state,set]=useState(null)
  const [warning,warn]=useState("")
  const [demo,show]=useState(false)
  const [bill,edit]=useState({name:"",item:"",amount:""})
  const guide=guidedInput(bill,user)
  const [prompt,choose]=useState("")
  const [attempt,retryLoad]=useState(0)
  const [saving,busy]=useState(false)
  const [expanded,open]=useState(false)
  useEffect(()=>{
    set(null);edit({name:"",item:"",amount:""});warn("")
    let live=true
    restore(user.id,scope).then(v=>{if(live)set(v)},()=>{if(live){warn(tr("Offline or sync unavailable","सिंक उपलब्ध नहीं है"))}})
    return ()=>{live=false}
  },[user.id,scope,attempt])
  const index=staff ? 0 : Math.max(0,Math.min(steps.length-1,Number(state?.index)||0))
  const [key,en,hindi,path]=steps[index]
  useEffect(()=>{if(expanded)milestone(scope,staff?"tour":key,"viewed")},[scope,staff,key,expanded])
  if(state?.finished && !state?.skipped?.length) return null
  if(!expanded) return <button className={btn} onClick={()=>open(true)}>{staff?tr("Your workspace","आपका कार्यक्षेत्र"):tr("Finish setup checklist","सेटअप सूची")} {state?.skipped?.length || ""}</button>
  if(!state && warning)return <div role="alert" className="space-y-2 rounded-xl border p-3">
    <p>{warning}</p><button className={btn} onClick={()=>retryLoad(x=>x+1)}>{tr("Retry","दोबारा कोशिश करें")}</button>
    <button className={btn} onClick={()=>open(false)}>{tr("Close","बंद करें")}</button>
  </div>
  if(!state)return <div className="h-20 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading setup"/>
  const advance=async skip=>{
    if(saving)return
    busy(true)
    try {
      const next=advanceGuide(steps.map(([id])=>id),state,index,skip,staff)
      await checkpoint(user.id,scope,next)
      set(next)
      milestone(scope,staff?"tour":key,skip?"skipped":"completed")
      if(next.finished){
        open(false)
        if(!state.finished)celebrate(user.workspace_id,tr("Workspace ready","कार्यक्षेत्र तैयार है"))
      }
    } finally {busy(false)}
  }
  return <section className="space-y-3 rounded-2xl border bg-card p-4 text-card-foreground" data-px-page>
    <div className="flex items-center justify-between"><h2 className="font-heading font-bold">{staff?tr("Your workspace","आपका कार्यक्षेत्र"):tr(en,hindi)}</h2>
      <button className={btn} onClick={()=>open(false)}>{tr("Close","बंद करें")}</button></div>
    {warning && <p role="status">{warning}</p>}
    {staff ? <><p>{tr("Use your invited email. Update your name and optional phone under Account → My profile.","आमंत्रित ईमेल से लॉग इन करें। नाम और फ़ोन मेरी प्रोफ़ाइल में बदलें।")}</p>
      <p>{tr("Browser menu → Add to Home screen","ब्राउज़र मेनू → होम स्क्रीन पर जोड़ें")}</p><WorkspaceProfile user={user}/></> :
    <><progress aria-label="Setup" value={index+1} max={steps.length} className="w-full"/>
      {state.skipped?.length>0 && <div className="flex flex-wrap gap-2">{steps.map(([id,a,b],i)=>state.skipped.includes(id)&&<button disabled={saving} className={btn} key={id} onClick={()=>set({...state,index:i})}>{tr(a,b)}</button>)}</div>}
      {key==="data" && <><p>{tr("Start fresh or map CSV / Excel columns. Check Zoho or Tally exports in the dry run first.","नया शुरू करें या CSV / Excel कॉलम मिलाएँ। पहले ड्राई रन देखें।")}</p>
        <button className={btn} onClick={()=>show(!demo)}>{demo?tr("Remove demo","डेमो हटाएँ"):tr("Preview demo","डेमो देखें")}</button>
        {demo && <p>Demo · Neha · 10 × 500 = 5,000 · {tr("Preview only","केवल उदाहरण")}</p>}</>}
      {key==="invoice" && <><FirstInvoice key={scope} tr={tr} user={user}/>{Object.entries(bill).map(([id,value],i)=><label className="block" key={id}>{tr(["Customer","Item","Amount"][i],["ग्राहक","वस्तु","राशि"][i])}<input className="block min-h-11 w-full rounded-xl border bg-background px-2" type={i===2?"number":"text"} min="0.01" step={i===2?"0.01":undefined} value={value} onChange={e=>edit({...bill,[id]:e.target.value})}/></label>)}
       <p>{guide?tr("Review tax and totals in the builder before saving or sharing.","सेव या शेयर करने से पहले बिल्डर में टैक्स और कुल देखें।"):tr("Enter customer, item and a positive price with up to two decimals to start a draft.","ड्राफ्ट के लिए ग्राहक, वस्तु और सही कीमत भरें।")}</p></>}
      {["profile","invoice"].includes(key) && <div className="break-words rounded-xl border p-3 text-sm">{profile.logo && <img alt="" className="size-9 object-contain" src={profile.logo}/>}<b>{profile.name}</b><p>{profile.email} · {profile.address}</p><hr/>{bill.name} · {bill.item} · {user.currency_code} {bill.amount||"0"}</div>}
      {key==="payment" && <p>{tr("Add your receiving UPI ID if applicable. Check payment instructions in the invoice preview.","लागू हो तो UPI आईडी जोड़ें। बिल में भुगतान निर्देश जाँचें।")}</p>}
      {key==="intro" && <div className="flex flex-wrap gap-2">{samples.map(pair=><button className={btn} key={pair[0]} onClick={()=>choose(tr(...pair))}>{tr(...pair)}</button>)}{prompt && <p>{tr("Copy into Nova","नोवा में पूछें")} · {prompt}</p>}</div>}
      <Link className={btn} state={key==="invoice" && guide ? {newInvoice:true,guide}:null} to={path}>{tr("Open","खोलें")} · {tr(en,hindi)}</Link>
    </>}
    <div key={key} className="flex flex-wrap gap-2"><ActionButton disabled={saving} className="bg-primary text-primary-foreground" run={()=>advance(false)}>{tr("Done","पूरा हुआ")}</ActionButton>
      {!staff && <ActionButton disabled={saving} primary={false} className="border" run={()=>advance(true)}>{tr("Baad mein","बाद में")}</ActionButton>}</div>
  </section>
}
