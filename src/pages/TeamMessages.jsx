import { useState, useEffect, useRef } from "react"
import { useSearchParams } from "react-router-dom"
import { supabase as db } from "@/api/backendClient"
import { useAuth } from "@/lib/AuthContext"
import { flags, roomLabel, noticeKey, sendParts } from "@/lib/teamInbox.mjs"
import { ChatExtras, ExtrasPicker, attach } from "@/components/workspace/ChatExtras"
import { ActionButton } from "@/components/ui/Experience"

const field="min-h-11 w-full rounded-xl border bg-background px-3"
const button="min-h-11 rounded-xl border px-3 text-sm font-semibold"
const primary="bg-primary text-primary-foreground"
async function result(query) {
  const {data,error}=await query
  if(error) throw new Error("Unavailable. Check membership, connection and permissions before retrying.")
  return data
}
function rpc(name,args){return result(db.rpc(name,args))}
export default function TeamMessages(){
  const {user}=useAuth()
  return user?.workspace_id ? <Inbox key={user.workspace_id+user.id} user={user}/> : null
}
function Inbox({user}){
  const [params,setParams]=useSearchParams()
  const [rooms,setRooms]=useState(null), [people,setPeople]=useState([]), [enabled,enable]=useState([])
  const [kind,type]=useState("private"),[title,name]=useState(""),[role,target]=useState("")
  const [peers,select]=useState([]),[tick,reload]=useState(0),[failed,fail]=useState(false)
  const hasColleague=people.some(person=>person.id!==user.id)
  const privileged=["admin","manager"].includes(user.role)
  const active=rooms?.find(x=>x.id===params.get("room"))
  const label=r=>roomLabel(r,people,user.id)
  useEffect(()=>{
    let live=true
    fail(false)
    Promise.all([rpc("workspace_peer_directory"),result(db.from("conversations").select("*").eq("workspace_id",user.workspace_id).order("created_at",{ascending:false})),
      Promise.all(flags.map(feature=>rpc("team_message_flag",{feature})))])
    .then(([directory,list,values])=>{
      if(!live)return
      if(!Array.isArray(directory?.members) || !Array.isArray(list)) throw new Error()
      setPeople(directory.members);setRooms(list);enable(flags.filter((_,i)=>values[i]===true))
    }).catch(()=>{if(live){fail(true);setRooms(null)}})
    return ()=>{live=false}
  },[tick,user.workspace_id])
  async function open(){
    const id=await rpc("open_team_chat",{kind_in:kind,peers:kind==="announcements"||role?[]:kind==="private"&&!peers.length?[params.get("peer")]:peers,title_in:title,role_in:role||null})
    setParams({room:id});reload(x=>x+1);select([]);name("");target("")
  }
  if(failed)return <p role="alert">Team messages unavailable. <button className={button} onClick={()=>reload(x=>x+1)}>Retry</button></p>
  if(!rooms)return <div className="h-40 animate-pulse rounded-2xl bg-muted" role="status">Loading messages…</div>
  return <section className="min-w-0 space-y-3" data-px-page>
    <div className="flex items-center justify-between"><h2 className="font-heading text-xl font-bold">Team messages</h2>
      <button className={button} onClick={()=>reload(x=>x+1)}>Refresh</button></div>
    <label className="block">Conversations<select className={field} value={active?.id||""} onChange={e=>setParams(e.target.value?{room:e.target.value}:{})}>
      <option value="">New conversation</option>{rooms.map(r=><option key={r.id} value={r.id}>{r.kind==="announcements"?"Announcement · ":""}{label(r)}</option>)}</select></label>
    {active ? <Thread key={active.id} {...{user,people,privileged,enabled}} room={active}/> :
     <div className="space-y-3 rounded-2xl border p-4">
      {params.get("room") && <p role="status">Chat unavailable. Refresh or check access.</p>}
      <label className="block">Audience<select className={field} value={kind} onChange={e=>{type(e.target.value);select([]);target("")}}>
        {["private","groups","announcements"].filter(v=>enabled.includes("messages."+v)&&(privileged||v==="private")).map(v=><option key={v} value={v}>{v}</option>)}</select></label>
      {kind!=="private" && <input aria-label="Conversation title" className={field} placeholder="Title" value={title} maxLength={100} onChange={e=>name(e.target.value)}/>}
      {kind==="groups" && <select aria-label="Role group" className={field} value={role} onChange={e=>{target(e.target.value);select([])}}>
        <option value="">Choose colleagues</option>{[...new Set(people.map(p=>p.role))].map(v=><option key={v}>{v}</option>)}</select>}
      {!hasColleague && <p role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-blue-950">A conversation needs another active team member. {privileged ? <a className="font-semibold underline" href="/team-management">Invite a colleague</a> : "Ask your admin to invite a colleague."}</p>}
      {kind==="announcements"?<p>All active colleagues at creation</p>:!role && people.filter(p=>p.id!==user.id).map(p=>
        <label key={p.id} className="flex min-h-11 items-center gap-3 break-words"><input type={kind==="private"?"radio":"checkbox"} name="colleague" checked={peers.includes(p.id)||(!peers.length && kind==="private" && params.get("peer")===p.id)} onChange={e=>select(kind==="private"?[p.id]:e.target.checked?[...peers,p.id]:peers.filter(id=>id!==p.id))}/>{p.name} · {p.role}</label>)}
      <ActionButton className={primary} disabled={!hasColleague || !enabled.includes("messages."+kind) || (kind!=="private"&&!title.trim()) || (kind!=="announcements"&&!role&&!peers.length&&!(kind==="private"&&params.get("peer")))} run={open}>Open chat</ActionButton>
    </div>}
  </section>
}
function Thread({room,user,people,privileged,enabled}){
  const [rows,set]=useState([]),[receipts,mark]=useState([]),[draft,write]=useState(""),[query,search]=useState("")
  const [max,limit]=useState(30),[version,bump]=useState(0),[failed,fail]=useState(false)
  const [reply,respond]=useState(null),[editing,edit]=useState(null),[prefs,configure]=useState(null)
  const nonce=useRef(null), files=useRef(null)
  const [record,choose]=useState(null), [extras,add]=useState([[],[]])
  const announcement=room.kind==="announcements"
  const refresh=()=>bump(x=>x+1)
  const act=(mid,op,value_in=null)=>rpc("team_message_action",{mid,op,value_in})
  const person=id=>people.find(p=>p.id===id)
  useEffect(()=>{
    let live=true
    result(db.from("conversation_members").select("*").eq("conversation_id",room.id).maybeSingle())
      .then(v=>{if(live)configure(v)}).catch(()=>{if(live)fail(true)})
    const channel=db.channel("chat:"+room.id).on("postgres_changes",{event:"*",schema:"public",table:"messages",filter:"conversation_id=eq."+room.id},refresh)
      .on("postgres_changes",{event:"*",schema:"public",table:"message_reads"},refresh).subscribe()
    const timer=setInterval(refresh,30000)
    document.addEventListener("visibilitychange",refresh)
    return ()=>{live=false;clearInterval(timer);document.removeEventListener("visibilitychange",refresh);db.removeChannel(channel)}
  },[room.id])
  useEffect(()=>{
    let live=true
    const timer=setTimeout(async()=>{
      try {
        let q=db.from("messages").select("*").eq("conversation_id",room.id).order("created_at",{ascending:false}).order("id").limit(max)
        if(query.trim())q=q.ilike("body","%"+query.trim()+"%")
        const list=await result(q)
        if(!live)return
        const seen=list.length?await result(db.from("message_reads").select("*").in("message_id",list.map(m=>m.id))):[]
        if(!live)return
        const ids=list.map(m=>m.id)
        const attachments=ids.length?await Promise.all([
          result(db.from("chat_attachments").select("message_id,mime,size_bytes").in("message_id",ids)),
          result(db.from("chat_record_cards").select("*").in("message_id",ids))
        ]):[[],[]]
        if(!live)return
        add(attachments);mark(seen);set(list.reverse());fail(false)
        const incoming=list.filter(m=>!m.deleted_at&&m.sender_id!==user.id&&!seen.some(r=>r.message_id===m.id&&r.user_id===user.id&&(document.hidden||r.read_at)))
        for(const m of incoming){
          if(!live)return
          await act(m.id,document.hidden?"delivered":"read")
        }
        if(incoming.length)window.dispatchEvent(new Event("px:read"))
      }catch{if(live){set([]);fail(true)}}
    },150)
    return ()=>{live=false;clearTimeout(timer)}
  },[room.id,user.id,max,version,query])
  const [sending,setSending]=useState(false)
  const [partial,setPartial]=useState(false)
  const progress=useRef({})
  function resetComposer(){
    progress.current={}
    setPartial(false)
    if(files.current)files.current.value=""
    choose(null)
    nonce.current=null;write("");respond(null);edit(null);search("");refresh()
  }
  async function send(){
    if(sending)return
    setSending(true)
    try {await deliver()}
    catch(error){
      if(progress.current.id)setPartial(true)
      throw error
    } finally {setSending(false)}
  }
  async function deliver(){
    if(editing)await act(editing,"edit",draft)
    else {
      nonce.current ||= crypto.randomUUID()
      const file=files.current?.files?.[0]
      if(file && (!file.size || file.size>1048576 || !["image/png","image/jpeg","application/pdf"].includes(file.type)))throw new Error("Choose a PNG, JPEG or PDF up to 1 MB")
      await sendParts(progress.current,
        ()=>rpc("post_team_message",{room:room.id,client_id:nonce.current,content:draft,parent_id:reply}),
        mid=>attach(mid,file,null),
        mid=>attach(mid,null,record))
    }
    resetComposer()
  }
  function download(){
    if(!announcement)return
    const url=URL.createObjectURL(new Blob([rows.filter(m=>!m.deleted_at).map(m=>m.created_at+" "+m.body).join("\n")],{type:"text/plain"}))
    const a=document.createElement("a");a.href=url;a.download="announcements.txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <div className="space-y-3">
    {announcement && <div className="flex flex-wrap items-center gap-2"><strong>Announcement</strong><button className={button} disabled={sending||!rows.some(m=>!m.deleted_at)} onClick={download}>Export visible announcements</button></div>}
    <input className={field} type="search" placeholder="Search this chat" aria-label="Search this chat" value={query} onChange={e=>{search(e.target.value);limit(30)}}/>
    {rows.some(m=>m.sender_id!==user.id && !m.deleted_at) && <DeviceAlerts user={user}/>}
    {prefs && <details><summary className="cursor-pointer py-3">Mute and quiet hours · local time</summary>
      <label className="block"><input type="checkbox" checked={prefs.muted} onChange={e=>configure({...prefs,muted:e.target.checked})}/> Mute</label>
      {["quiet_start","quiet_end"].map((k,i)=><label key={k}>{i?"Until":"From"}<input className={field} type="time" value={prefs[k]?.slice(0,5)||""} onChange={e=>configure({...prefs,[k]:e.target.value})}/></label>)}
      <ActionButton className={button} run={()=>rpc("team_chat_preferences",{room:room.id,mute:prefs.muted,starts:prefs.quiet_start||null,ends:prefs.quiet_end||null})}>Save preferences</ActionButton>
    </details>}
    {failed?<p role="alert">Messages unavailable. <button type="button" onClick={refresh}>Retry</button></p>:!rows.length && <p>No messages to show.</p>}
    {rows.length===max && <button className={button} onClick={()=>limit(max+30)}>Load older messages</button>}
    <ol className="max-h-[50dvh] space-y-3 overflow-y-auto">{rows.map(m=>{
      const own=m.sender_id===user.id
      const statuses=receipts.filter(r=>r.message_id===m.id&&r.user_id!==m.sender_id)
      const author=person(m.sender_id)
      return <li key={m.id} className={"break-words rounded-2xl p-3 "+(own?"bg-blue-50 text-blue-950 dark:bg-muted dark:text-foreground":"border")}>
        <b>{author?.name||"Former member"} · {author?.role}</b> <time className="text-xs">{new Date(m.created_at).toLocaleString()}</time>
        {m.deleted_at?<p>Message deleted</p>:<>
          {m.reply_id && <blockquote className="truncate border-l-2 pl-2 text-sm">Reply · {rows.find(x=>x.id===m.reply_id)?.body || "Earlier message"}</blockquote>}
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}{m.edited_at?" (edited)":""}</p>
          <ChatExtras media={extras[0].find(v=>v.message_id===m.id)} card={extras[1].find(v=>v.message_id===m.id)}/>
          {own && <small>{statuses.some(r=>r.read_at)?"Read":statuses.length?"Delivered":"Sent"}
          {announcement && enabled.includes("messages.read_reports") && " · "+statuses.filter(r=>r.read_at).length+" read · "+statuses.filter(r=>r.acknowledged_at).length+" acknowledged"}</small>}
          <div className="flex flex-wrap gap-1">
            {!announcement && <button disabled={sending||partial} className={button} onClick={()=>{respond(m.id);edit(null);nonce.current=null}}>Reply</button>}
            {own && !announcement && Date.now()-Date.parse(m.created_at)<900000 && <button disabled={sending||partial} className={button} onClick={()=>{edit(m.id);respond(null);write(m.body)}}>Edit</button>}
            {own && <ActionButton primary={false} run={async()=>{await act(m.id,"delete");refresh()}}>Delete</ActionButton>}
            {!own && (announcement ? <ActionButton run={async()=>{await act(m.id,"ack");refresh()}}>{statuses.some(s=>s.user_id===user.id&&s.acknowledged_at)?"Acknowledged":"Got it"}</ActionButton> :
             <ActionButton primary={false} run={async()=>{await act(m.id,"react","👍");refresh()}}>👍 React</ActionButton>)}
            {statuses.some(x=>x.reaction) && <span>👍 {statuses.filter(x=>x.reaction).length}</span>}
          </div>
        </>}
      </li>
    })}</ol>
    {(!announcement||privileged)&&<div className="space-y-2">
      {partial && <div role="status" className="rounded-xl border p-3">
        <p>Text sent. Retry the remaining attachment or record without sending the text again.</p>
        <button className={button} disabled={sending} onClick={resetComposer}>Discard remaining extras</button>
      </div>}
      <fieldset disabled={sending||partial} className="min-w-0 space-y-2">
      {(reply||editing)&&<button className={button} onClick={()=>{respond(null);edit(null);write("");nonce.current=null}}>Cancel {reply?"reply":"edit"}</button>}
      {!editing && <ExtrasPicker workspace={user.workspace_id} files={files} record={record} choose={choose} enabled={enabled.includes("messages.record_links")}/>}
      <textarea className={field} aria-label="Message" value={draft} maxLength={4000} onChange={e=>{write(e.target.value);nonce.current=null}}/>
      </fieldset>
      <ActionButton key={partial?"retry":"send"} className={primary} disabled={sending||!draft.trim()} run={send}>{partial?"Retry extras":editing?"Save edit":"Send"}</ActionButton>
    </div>}
  </div>
}

function DeviceAlerts({user}) {
  const key=noticeKey(user.id,user.workspace_id)
  const [on,setOn]=useState(()=>{try{return window.Notification?.permission==="granted" && localStorage.getItem(key)==="on"}catch{return false}})
  if(!window.Notification || !navigator.serviceWorker)return null
  return <div className="space-y-1 text-sm">
    <p>While Plivex is open in the background, your device can show sender names and previews, including on the lock screen.</p>
    <ActionButton primary={false} className={button} run={async()=>{
      if(!on && await window.Notification.requestPermission()!=="granted")throw new Error("Notifications blocked. Check browser permissions.")
      if(!on && !(await navigator.serviceWorker.getRegistration())?.showNotification)throw new Error("Device alerts unavailable. Use the bell instead.")
      localStorage.setItem(key,on?"off":"on")
      setOn(!on)
    }}>{on?"Disable device alerts":"Enable device alerts"}</ActionButton>
  </div>
}
