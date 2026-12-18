import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const ORIGINS=new Set(["https://plivex.in","https://www.plivex.in","https://plivex.netlify.app"]);
const allowed=(origin:string|null)=>!origin||ORIGINS.has(origin)||/^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.(?:pages|workers)\.dev$/.test(origin);
const cors=(origin:string|null)=>({"Access-Control-Allow-Origin":origin&&allowed(origin)?origin:"https://plivex.in","Vary":"Origin","Access-Control-Allow-Headers":"authorization,x-client-info,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"});
const json=(body:unknown,status:number,origin:string|null)=>new Response(JSON.stringify(body),{status,headers:{...cors(origin),"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(!allowed(origin))return json({error:"Origin not allowed."},403,origin);
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors(origin)});
 if(req.method!=="POST")return json({error:"Method not allowed."},405,origin);
 const authorization=req.headers.get("Authorization");
 if(!authorization?.startsWith("Bearer "))return json({error:"Please sign in."},401,origin);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY");
  if(!url||!anon)return json({error:"Email integration status service is not configured."},503,origin);
  const db=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await db.auth.getUser();
  if(authError||!user)return json({error:"Your session expired. Please sign in again."},401,origin);
  const {data:profile,error:profileError}=await db.from("profiles").select("workspace_id,role").eq("id",user.id).maybeSingle();
  if(profileError||!profile?.workspace_id)return json({error:"Workspace not found."},403,origin);
  if(!["admin","manager","accountant"].includes(String(profile.role||"").toLowerCase()))return json({error:"You do not have permission to manage workspace email integration."},403,origin);
  const body=await req.json().catch(()=>({}));
  const action=String(body?.action||"status");
  const apiKey=Deno.env.get("BREVO_API_KEY")||"";
  const fromAddress=(Deno.env.get("BREVO_FROM_EMAIL")||"").trim();
  const fromName=(Deno.env.get("BREVO_FROM_NAME")||"Plivex").trim();
  const validFrom=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress);
  const status={provider:"Brevo",apiKeyStatus:apiKey?"configured":"missing",fromAddress:validFrom?fromAddress:"",fromAddressStatus:validFrom?"configured":"missing",ready:Boolean(apiKey&&validFrom)};
  if(action==="status")return json({ok:true,...status},200,origin);
  if(action!=="test_send")return json({error:"Unknown email integration action."},400,origin);
  if(!apiKey||!validFrom)return json({error:"Brevo is not ready. Configure BREVO_API_KEY and BREVO_FROM_EMAIL in the Supabase Edge Function secrets first.",...status},409,origin);
  if(!user.email)return json({error:"Your signed-in account has no email address for the test message.",...status},422,origin);
  const response=await fetch("https://api.brevo.com/v3/smtp/email",{
   method:"POST",
   headers:{"api-key":apiKey,"Content-Type":"application/json","Accept":"application/json"},
   body:JSON.stringify({sender:{email:fromAddress,name:fromName},to:[{email:user.email}],subject:"Plivex email integration test",textContent:"Your Plivex workspace email integration is working. This is a test message requested by an authorised workspace user."})
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){
   console.error("Brevo test send failed",{status:response.status,code:payload?.code});
   return json({error:"Brevo rejected the test message. Verify the sender address and Brevo account permissions.",...status},502,origin);
  }
  return json({ok:true,...status,recipient:user.email,messageId:payload?.messageId||null},200,origin);
 }catch(error){
  console.error("workspace-email-readiness failed",error);
  return json({error:"Email integration status could not be checked. Please retry."},500,origin);
 }
});
