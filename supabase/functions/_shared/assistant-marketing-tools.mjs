export function marketingIntent(text) {
  const cmd=String(text||"").trim();
  if(/^suggest campaign segment$/i.test(cmd))return {tool:"suggest_segment"};
  const match=/^(draft campaign|report campaign result) ([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(cmd);
  return match?{tool:match[1].toLowerCase()==="draft campaign"?"draft_campaign":"report_campaign_result",id:match[2]}:null;
}
export async function marketingReply(client,ws,intent){
  if(!ws)return "Your workspace is unavailable.";
  if(intent.tool==="suggest_segment"){
    const r=await client.from("workspace_marketing_audiences").select("name,company_filter").eq("workspace_id",ws).order("created_at",{ascending:false}).limit(3);
    return r.error?"Audiences unavailable.":r.data?.length?"Review these existing segments and preview consenting recipients: "+r.data.map(a=>a.name).join(", "):"Create a company segment and record customer consent before previewing it.";
  }
  const campaign=await client.from("workspace_marketing_campaigns").select("name,template_id").eq("workspace_id",ws).eq("id",intent.id).maybeSingle();
  if(!campaign.data || campaign.error)return "Campaign unavailable.";
  if(intent.tool==="draft_campaign"){
    const t=await client.from("workspace_marketing_templates").select("subject,body").eq("workspace_id",ws).eq("id",campaign.data.template_id).maybeSingle();
    return t.data?"Draft for review\n"+t.data.subject+"\n\n"+t.data.body:"Template unavailable.";
  }
  const r=await client.rpc("main_workspace_campaign_result",{w:ws,p_campaign:intent.id});
  return r.error?"Results unavailable.":"Messages: "+JSON.stringify(r.data.messages)+"\nAttributed invoice revenue by currency: "+JSON.stringify(r.data.attributed_revenue);
}
