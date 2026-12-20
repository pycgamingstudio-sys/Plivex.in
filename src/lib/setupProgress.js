import { supabase } from "@/api/backendClient"
export const validGstin = value => /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value.trim().toUpperCase())
const queues = new Map()
export async function restore(user,scope) {
  const {data,error}=await supabase.from("workspace_setup_progress").select("state,started_at").eq("user_id",user).eq("scope",scope).maybeSingle()
  if(error) throw new Error("Setup could not sync. Check your connection.")
  return data?.state || {}
}
export function checkpoint(user,scope,state) {
  const key=user+"/"+scope
  const run=(queues.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{
    const {error}=await supabase.from("workspace_setup_progress").upsert({user_id:user,scope,state,updated_at:new Date().toISOString()},{onConflict:"user_id,scope"})
    if(error) throw new Error("Progress not synced. Retry online.")
  })
  queues.set(key,run)
  run.finally(()=>{if(queues.get(key)===run) queues.delete(key)}).catch(()=>{})
  return run
}
export function milestone(scope,step,event) {
  if (!scope) return
  supabase.from("workspace_setup_events").upsert({scope,step:String(step),event},
    {onConflict:"user_id,scope,step,event",ignoreDuplicates:true}).then(()=>{},()=>{})
}
