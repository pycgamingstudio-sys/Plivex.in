export const hrIntent=text=>/^summarize (my )?leave$/i.test(String(text||"").trim())?"summarize_leave":/^list my payslips$/i.test(String(text||"").trim())?"list_my_payslips":null;
export async function hrReply(client,ws,userId,tool){
  const emp=await client.from("workspace_hr_employees").select("id").eq("workspace_id",ws).eq("user_id",userId).maybeSingle();
  if(!emp.data)return "Your employee record is unavailable.";
  const payslips=tool==="list_my_payslips";
  let query=client.from(payslips?"workspace_hr_payslips":"workspace_hr_leave_requests").select(payslips?"net,published_at":"status,starts_on,ends_on")
    .eq("workspace_id",ws).eq("employee_id",emp.data.id);
  if(payslips)query=query.not("published_at","is",null);
  const {data,error}=await query.order("created_at",{ascending:false}).limit(12);
  if(error)return "Could not read your records.";
  return data?.length?data.map(r=>payslips?"Net pay "+r.net+" · published "+r.published_at.slice(0,10):r.starts_on+" – "+r.ends_on+" · "+r.status).join("\n"):"No matching records.";
}
