const tokenDigest = async (token:string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
const escapeMarketingHtml = (value:string) => value.replace(/[&<>]/g,(ch:string)=>({ "&":"&amp;","<":"&lt;",">":"&gt;" } as Record<string,string>)[ch] || ch);
export async function unsubscribeMarketing(admin:any,token:unknown) {
  if(typeof token!=="string" || !/^[a-f0-9]{64}$/.test(token))return {ok:false};
  const result=await admin.rpc("main_workspace_marketing_unsubscribe",{p_hash:await tokenDigest(token)});
  return {ok:!result.error && result.data===true};
}
export async function dispatchMarketing(ctx:any,campaignId:string) {
  const w=ctx.workspaceId;
  for(const permission of ["marketing.manage","message.send"]){
    const r=await ctx.admin.rpc("main_workspace_user_has_permission",{p_workspace_id:w,p_user_id:ctx.user.id,p_permission_key:permission});
    if(r.error || r.data!==true)throw new Error("ACCESS_DENIED");
  }
  const scope=await ctx.admin.rpc("main_workspace_user_can_access_scope",{p_workspace_id:w,p_user_id:ctx.user.id,p_scope_type:"workspace",p_scope_id:"*"});
  if(scope.error || scope.data!==true)throw new Error("ACCESS_DENIED");
  const c=await ctx.admin.from("workspace_marketing_campaigns").select("template_id,country_code,status,schedule_at")
    .eq("workspace_id",w).eq("id",campaignId).is("deleted_at",null).maybeSingle();
  if(!c.data || c.data.status!=="queued")throw new Error("QUEUED_CAMPAIGN_REQUIRED");
  if(Date.parse(c.data.schedule_at)>Date.now())return {ok:true,accepted:0,status:"Scheduled"};
  const t=await ctx.admin.from("workspace_marketing_templates").select("channel").eq("workspace_id",w).eq("id",c.data.template_id).single();
  if(t.error || !t.data)throw new Error("TEMPLATE_UNAVAILABLE");
  // Deployment credentials may belong to one business. Bind the sender and country review to that workspace.
  const country=c.data.country_code,channel=t.data.channel;
  const senderRaw=Deno.env.get("MAIL_FROM")||"", address=Deno.env.get("MARKETING_SENDER_ADDRESS"),mailKey=Deno.env.get("BREVO_API_KEY");
  const senderMatch=senderRaw.match(/^\s*"?([^"<]*)"?\s*<([^<>]+)>\s*$/);
  const senderEmail=(senderMatch?senderMatch[2]:senderRaw).trim();
  const senderName=(senderMatch?.[1]||Deno.env.get("MAIL_FROM_NAME")||"Plivex").trim().slice(0,80);
  const sender=senderEmail.includes("@")?{email:senderEmail,name:senderName}:null;
  if (channel !== "email") return {ok:true,accepted:0,status:"UNSUPPORTED CHANNEL — EMAIL ONLY"};
  if(Deno.env.get("MARKETING_SENDER_WORKSPACE")!==w || !address || !sender || !mailKey ||
    !(Deno.env.get("MARKETING_REVIEWED_CHANNELS") || "").split(",").map(x=>x.trim()).includes(country+"/email"))
    return {ok:true,accepted:0,status:"PENDING CREDENTIALS / COUNTRY REVIEW"};
  const batch=await ctx.admin.from("workspace_marketing_messages").select("id").eq("workspace_id",w).eq("campaign_id",campaignId).eq("status","queued").order("created_at").limit(10);
  if(batch.error)throw new Error("QUEUE_UNAVAILABLE");
  let accepted=0;
  for(const row of batch.data){
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
    const claim=await ctx.admin.rpc("main_workspace_marketing_claim",{w,p_message:row.id,p_token_hash:await tokenDigest(token)});
    if(claim.error)throw new Error("CLAIM_FAILED");
    if(!claim.data?.ok)continue;
    const msg=claim.data,link=(Deno.env.get("PLIVEX_APP_URL") || "https://plivex.in").replace(/\/$/,"")+"/unsubscribe/"+token;
    const textContent=msg.body+"\n\n"+address+"\nUnsubscribe: "+link;
    const htmlContent="<div style=\"font-family:Arial,sans-serif;white-space:pre-wrap\">"+escapeMarketingHtml(msg.body)+"</div><hr><p>"+escapeMarketingHtml(address)+"</p><p><a href=\""+link+"\">Unsubscribe</a></p>";
    const response=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":mailKey,"Content-Type":"application/json",Accept:"application/json"},
      body:JSON.stringify({sender,to:[{email:msg.to}],subject:msg.subject,textContent,htmlContent,headers:{"List-Unsubscribe":"<"+link+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})});
    const receipt=await response.json().catch(()=>({}));
    const providerId=receipt.messageId;
    if(!response.ok || !providerId)throw new Error("PROVIDER_RECEIPT_REQUIRES_REVIEW");
    const verified=await ctx.admin.rpc("main_workspace_marketing_receipt",{w,p_message:row.id,p_provider:providerId});
    if(verified.error || verified.data!==true)throw new Error("PROVIDER_RECEIPT_REQUIRES_REVIEW");
    accepted++;
  }
  return {ok:true,accepted,status:"Provider accepted "+accepted+" messages"};
}

export async function marketingReadiness(ctx:any,campaignId:string) {
  const w=ctx.workspaceId;
  for(const permission of ["marketing.manage","message.send"]){
    const r=await ctx.admin.rpc("main_workspace_user_has_permission",{p_workspace_id:w,p_user_id:ctx.user.id,p_permission_key:permission});
    if(r.error || r.data!==true)throw new Error("ACCESS_DENIED");
  }
  const scope=await ctx.admin.rpc("main_workspace_user_can_access_scope",{p_workspace_id:w,p_user_id:ctx.user.id,p_scope_type:"workspace",p_scope_id:"*"});
  if(scope.error || scope.data!==true)throw new Error("ACCESS_DENIED");
  const c=await ctx.admin.from("workspace_marketing_campaigns").select("template_id,country_code,status")
    .eq("workspace_id",w).eq("id",campaignId).is("deleted_at",null).maybeSingle();
  if(!c.data)throw new Error("CAMPAIGN_NOT_FOUND");
  const t=await ctx.admin.from("workspace_marketing_templates").select("channel,provider_template,provider_approved_at")
    .eq("workspace_id",w).eq("id",c.data.template_id).is("deleted_at",null).single();
  if(t.error || !t.data)throw new Error("TEMPLATE_UNAVAILABLE");
  const blockers:string[]=[];
  if(t.data.channel==="email"){
    if(Deno.env.get("MARKETING_SENDER_WORKSPACE")!==w)blockers.push("Email sender is not configured for this workspace.");
    if(!Deno.env.get("MAIL_FROM") || !Deno.env.get("MARKETING_SENDER_ADDRESS") || !Deno.env.get("BREVO_API_KEY"))blockers.push("Brevo API credentials or sender identity are missing.");
    if(!(Deno.env.get("MARKETING_REVIEWED_CHANNELS")||"").split(",").map(x=>x.trim()).includes(c.data.country_code+"/email"))blockers.push("Email channel has not passed the workspace country/compliance review.");
  }else blockers.push("Only email campaigns are supported; other channels are disabled.");
  return {ok:true,ready:blockers.length===0,channel:t.data.channel,blockers};
}
