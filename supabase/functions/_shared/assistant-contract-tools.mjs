const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
export function contractIntent(text) {
  const input=String(text || "").trim();
  if (/^flag expiring contracts[.!?]?$/i.test(input)) return {tool:"flag_expiring"};
  const match=new RegExp("^(summarize contract|draft contract from template) ("+uuid+")[.!?]?$","i").exec(input);
  return match ? {tool:match[1].toLowerCase().startsWith("draft")?"draft_contract_from_template":"summarize_contract",id:match[2].toLowerCase()} : null;
}
export async function contractReply(client,ws,intent) {
  if (!ws) return "I could not find your Main Workspace.";
  if (intent.tool==="flag_expiring") {
    const today=new Date(), last=new Date(today);
    last.setUTCDate(last.getUTCDate()+30);
    const {data,error}=await client.from("workspace_contracts").select("id,title,renewal_on").eq("workspace_id",ws)
      .gte("renewal_on",today.toISOString().slice(0,10)).lte("renewal_on",last.toISOString().slice(0,10)).order("renewal_on").limit(25);
    if (error) return "Could not check renewals.";
    return data?.length ? data.map(r=>r.title+" · renews "+r.renewal_on).join("\n") : "No contract renewals in the next 30 days.";
  }
  const draft=intent.tool==="draft_contract_from_template";
  let query=client.from(draft?"workspace_contract_templates":"workspace_contract_versions").select("title,body").eq("workspace_id",ws)
    .eq(draft?"id":"contract_id",intent.id);
  if (!draft) query=query.order("revision",{ascending:false}).limit(1);
  const {data,error}=await query.maybeSingle();
  if (error || !data) return "This contract or template is unavailable to your account.";
  return draft ? "Draft for your review: "+data.title+"\n\n"+data.body :
    data.title+"\n\n"+String(data.body).split(/(?<=[.!?])\s+|\n+/).slice(0,3).join(" ").slice(0,1000);
}
