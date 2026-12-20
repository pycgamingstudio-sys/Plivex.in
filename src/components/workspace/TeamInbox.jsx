import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { MessageCircle } from "lucide-react"
import { supabase } from "@/api/backendClient"
import { chatUrl,quiet,newAlerts,noticeKey } from "@/lib/teamInbox.mjs"

export function useTeamInbox(user) {
  const [snapshot,save]=useState(null)
  const id=user?.id, ws=user?.workspace_id
  useEffect(()=>{
    let live=true, timer, rev=0, previous=null
    const set=items=>save({id,ws,items})
    set([])
    if(!id || !ws || !supabase?.rpc) return
    async function refresh(){
      const seq=++rev
      try {
        const {data,error}=await supabase.rpc("team_inbox")
        if(!live || rev!==seq)return
        if(error || !Array.isArray(data)){previous=null;set([]);return}
        if(!data.length){previous=[];set([]);return}
        const [people,prefs,rooms]=await Promise.all([
          supabase.rpc("workspace_peer_directory"),
          supabase.from("conversation_members").select("*"),
          supabase.from("conversations").select("id,kind").eq("workspace_id",ws)
        ])
        if(!live || seq!==rev)return
        if(prefs.error || rooms.error || people.error){previous=null;set([]);return}
        const rows=data.filter(x=>rooms.data?.some(r=>r.id===x.room)).map(x=>{
          const p=people.data?.members?.find(y=>y.id===x.sender)
          return {...x,name:p?p.name+" ("+p.role+")":"Team member",
            silent:!prefs.data?.some(y=>y.conversation_id===x.room && y.user_id===id && !quiet(y)),
            bulletin:rooms.data.find(r=>r.id===x.room).kind==="announcements"}
        })
        set(rows)
        const alerts=newAlerts(previous,rows)
        previous=rows
        if(document.hidden && alerts.length && window.Notification?.permission==="granted" && navigator.serviceWorker){
          try {
            const sw=await navigator.serviceWorker.getRegistration()
            for(const x of alerts){
              if(!live || seq!==rev || !document.hidden || localStorage.getItem(noticeKey(id,ws))!=="on")break
              await sw?.showNotification((x.bulletin?"Announcement · ":"")+x.name,{
                body:x.unread>1?x.unread+" new messages":String(x.preview||"New message").slice(0,100),
                tag:"px-chat-"+id+x.room+x.sender,data:{teamRoom:x.room},silent:true,
                actions:[{action:"open",title:"Open chat"}]
              })
            }
          }catch{/* The bell remains available if the device blocks notifications. */}
        }
      }catch{if(live && seq===rev)set([])}
    }
    const schedule=()=>{clearTimeout(timer);timer=setTimeout(refresh,250)}
    refresh()
    const interval=setInterval(()=>{if(!document.hidden)refresh()},60000)
    const channel=supabase.channel("inbox:"+id+":"+ws).on("postgres_changes",{schema:"public",table:"messages",event:"*"},schedule).subscribe()
    window.addEventListener("px:read",schedule)
    window.addEventListener("focus",schedule)
    return ()=>{live=false;clearTimeout(timer);clearInterval(interval);window.removeEventListener("px:read",schedule);window.removeEventListener("focus",schedule);supabase.removeChannel(channel)}
  },[id,ws])
  return snapshot?.id===id && snapshot?.ws===ws ? snapshot?.items || [] : []
}
export function ChatLink({items}) {
  const n=items.reduce((a,x)=>a+Number(x.unread),0)
  return <Link className="relative grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted" to="/workspace/messages" aria-label={"Messages, "+n+" unread"} title="Messages">
    <MessageCircle size={19}/>{n>0 && <span className="absolute right-0 top-0 rounded-full bg-primary px-1 text-xs text-primary-foreground">{n>99?"99+":n}</span>}
  </Link>
}
export function BellChats({items,close}) {
  return items.filter(x=>!x.silent).map(x=><Link key={x.room+x.sender} onClick={close} to={chatUrl(x.room)} className="block break-words rounded-xl border p-3">
    {x.bulletin && <b>Announcement · </b>}{x.unread>1 ? x.unread+" new messages from "+x.name : x.name+": "+x.preview}
    <span className="block text-sm font-semibold text-primary">Open chat</span>
  </Link>)
}
