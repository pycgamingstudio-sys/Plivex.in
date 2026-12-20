export const flags = Object.freeze(["messages.private","messages.announcements","messages.groups","messages.record_links","messages.read_reports"])
export function quiet(settings, date=new Date()) {
  if(settings?.muted) return true
  const a=settings?.quiet_start?.slice(0,5), b=settings?.quiet_end?.slice(0,5)
  if(!a || !b || a===b) return false
  const now=String(date.getHours()).padStart(2,"0")+":"+String(date.getMinutes()).padStart(2,"0")
  return a<b ? now>=a && now<b : now>=a || now<b
}
export function chatUrl(id) {
  return "/workspace/messages?room="+encodeURIComponent(id)
}
export function roomLabel(room,people,self) {
  if(room.kind!=="private") return room.title
  const peer=people.find(x=>x.id!==self && room.pair_key?.split(":").includes(x.id))
  return peer ? peer.name+" ("+peer.role+")" : "Private chat"
}

export const noticeKey=(id,ws)=>"px.chat-notices."+id+"."+ws
export function newAlerts(previous,rows){
  if(!previous)return []
  return rows.filter(x=>!x.silent && Number(x.unread)>Number(previous.find(y=>y.room===x.room && y.sender===x.sender)?.unread||0))
}

// Keep the server message ID when a later step fails. A retry only resumes
// unfinished work, including when the file succeeded before a card failed.
export async function sendParts(progress,post,upload,link) {
  if(!progress.id)progress.id=await post()
  if(!progress.id)throw new Error("Message not confirmed. Please retry.")
  if(!progress.uploaded){
    await upload(progress.id)
    progress.uploaded=true
  }
  await link(progress.id)
}
