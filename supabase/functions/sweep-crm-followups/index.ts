import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { escapeEmailHtml, sendEmail, validEmail } from "../_shared/email.ts";

const safeEqual=(left:string,right:string)=>{
 if(left.length!==right.length)return false;
 let diff=0;for(let i=0;i<left.length;i++)diff|=left.charCodeAt(i)^right.charCodeAt(i);
 return diff===0;
};

Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405});
 const url=Deno.env.get("SUPABASE_URL");
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return Response.json({error:"Scheduler is not configured."},{status:503});
 try{
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const supplied=req.headers.get("x-cron-secret")||"";
  const {data:config,error:configError}=await admin.from("crm_followup_reminder_cron_config")
   .select("secret").eq("singleton",true).maybeSingle();
  if(configError||!config?.secret||supplied.length<32||!safeEqual(supplied,config.secret))
   return Response.json({error:"Unauthorized scheduler request."},{status:401});
  const now=new Date();
  const {data:events,error}=await admin.from("crm_followup_reminder_events")
   .select("id,workspace_id,activity_id,schedule_version,recipient_user_id,scheduled_for,status")
   .eq("status","scheduled").lte("scheduled_for",now.toISOString())
   .order("scheduled_for",{ascending:true}).limit(100);
  if(error)throw error;
  let sent=0,cancelled=0,failed=0,skipped=0;
  for(const event of events||[]){
   const {data:claimed,error:claimError}=await admin.from("crm_followup_reminder_events")
    .update({status:"sending",attempt_count:1,updated_at:new Date().toISOString()})
    .eq("id",event.id).eq("status","scheduled").eq("schedule_version",event.schedule_version)
    .select("id").maybeSingle();
   if(claimError){failed++;continue;}
   if(!claimed){skipped++;continue;}
   const {data:activity,error:activityError}=await admin.from("lead_activities")
    .select("id,workspace_id,lead_id,activity_type,body,due_at,completed_at,reminder_opt_out,reminder_schedule_version")
    .eq("id",event.activity_id).eq("workspace_id",event.workspace_id).maybeSingle();
   if(activityError)throw activityError;
   if(!activity||activity.completed_at||activity.reminder_opt_out||
      Number(activity.reminder_schedule_version)!==Number(event.schedule_version)||
      !activity.due_at||new Date(activity.due_at).getTime()>now.getTime()){
    await admin.from("crm_followup_reminder_events").update({status:"cancelled",updated_at:new Date().toISOString()}).eq("id",event.id).eq("status","sending");
    cancelled++;continue;
   }
   const {data:lead,error:leadError}=await admin.from("leads")
    .select("name,company,stage").eq("id",activity.lead_id).eq("workspace_id",event.workspace_id).maybeSingle();
   if(leadError)throw leadError;
   const {data:recipient,error:recipientError}=await admin.from("profiles")
    .select("email,full_name,workspace_id").eq("id",event.recipient_user_id).maybeSingle();
   if(recipientError)throw recipientError;
   const to=String(recipient?.email||"").trim().toLowerCase();
   if(!recipient||recipient.workspace_id!==event.workspace_id||!validEmail(to)){
    await admin.from("crm_followup_reminder_events").update({status:"failed",failure_reason:"Assigned team member email is unavailable.",updated_at:new Date().toISOString()}).eq("id",event.id).eq("status","sending");
    failed++;continue;
   }
   const leadName=escapeEmailHtml(String(lead?.name||"Lead"));
   const company=escapeEmailHtml(String(lead?.company||""));
   const body=escapeEmailHtml(String(activity.body||"Follow up with this lead."));
   const due=new Date(activity.due_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});
   const html='<!doctype html><html><body style="font-family:Arial,sans-serif;color:#171717"><div style="max-width:560px;margin:auto;padding:24px"><h2>CRM follow-up reminder</h2><p>Hello '+escapeEmailHtml(String(recipient.full_name||"team member"))+',</p><p>Your follow-up is due for <b>'+leadName+'</b>'+(company?' ('+company+')':'')+'.</p><p>'+body+'</p><p>Due: <b>'+escapeEmailHtml(due)+'</b></p><p>Open Plivex Main Workspace to update the activity.</p></div></body></html>';
   const result=await sendEmail({to,subject:"CRM follow-up due: "+String(lead?.name||"Lead").slice(0,100),html});
   if(result.sent){
    const {error:updateError}=await admin.from("crm_followup_reminder_events")
     .update({status:"sent",sent_at:new Date().toISOString(),failure_reason:null,updated_at:new Date().toISOString()})
     .eq("id",event.id).eq("status","sending");
    if(updateError)throw updateError;
    sent++;
   }else{
    await admin.from("crm_followup_reminder_events").update({status:"failed",failure_reason:result.reason,updated_at:new Date().toISOString()}).eq("id",event.id).eq("status","sending");
    failed++;
   }
  }
  return Response.json({ok:true,processed:(events||[]).length,sent,cancelled,failed,skipped});
 }catch(error){
  console.error("CRM follow-up reminder sweep failed",error instanceof Error?error.message:"unknown error");
  return Response.json({error:"CRM follow-up scheduler failed."},{status:500});
 }
});
