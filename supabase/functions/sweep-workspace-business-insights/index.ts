import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { buildWorkspaceOperationalInsights } from "../_shared/operational-insights.mjs";

const safeEqual=(left:string,right:string)=>{
 if(left.length!==right.length)return false;
 let difference=0;for(let index=0;index<left.length;index++)difference|=left.charCodeAt(index)^right.charCodeAt(index);
 return difference===0;
};
const dateDaysAgo=(days:number)=>{const d=new Date();d.setUTCDate(d.getUTCDate()-days);return d.toISOString().slice(0,10);};
const EMPTY={data:[],error:null};
const ALLOWED_ORIGINS=new Set(["https://plivex.in","https://www.plivex.in","https://plivex.netlify.app","https://deploy-preview-139--plivex.netlify.app"]);
const corsHeaders=(origin:string)=>({
 "Access-Control-Allow-Origin":ALLOWED_ORIGINS.has(origin)?origin:"https://plivex.in",
 "Vary":"Origin",
 "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version, x-cron-secret",
 "Access-Control-Allow-Methods":"POST, OPTIONS"
});
const respond=(body:unknown,status=200,origin="")=>new Response(JSON.stringify(body),{
 status,headers:{...corsHeaders(origin),"Content-Type":"application/json"}
});

async function scanWorkspace(admin:any,workspaceId:string,role:string,today:string){
 const canFinancial=["admin","manager","accountant"].includes(role);
 const canInventory=["admin","manager","storekeeper"].includes(role);
 const canCrm=["admin","manager"].includes(role);
 const canPurchasing=["admin","manager","accountant","storekeeper"].includes(role);
 const [i,e,st,l,po,ta,ib]=await Promise.all([
  canFinancial?admin.from("invoices").select("id,number,issue_date,due_date,currency,total,status,is_draft").eq("workspace_id",workspaceId).eq("is_draft",false).limit(1000):Promise.resolve(EMPTY),
  canFinancial?admin.from("expenses").select("date,amount,currency_code,status").eq("workspace_id",workspaceId).gte("date",dateDaysAgo(150)).limit(1500):Promise.resolve(EMPTY),
  canInventory?admin.from("stock").select("id,name,sku,quantity,low_stock,unit").eq("workspace_id",workspaceId).limit(1500):Promise.resolve(EMPTY),
  canCrm?admin.from("leads").select("id,name,company,next_follow_up_at").eq("workspace_id",workspaceId).not("next_follow_up_at","is",null).lt("next_follow_up_at",today+"T00:00:00Z").limit(500):Promise.resolve(EMPTY),
  canPurchasing?admin.from("purchase_orders").select("id,supplier_name,supplier_reference,status,expected_date").eq("workspace_id",workspaceId).not("expected_date","is",null).lt("expected_date",today).limit(500):Promise.resolve(EMPTY),
  canCrm?admin.from("lead_activities").select("id,activity_type,body,due_at,completed_at").eq("workspace_id",workspaceId).is("completed_at",null).not("due_at","is",null).lt("due_at",today+"T00:00:00Z").limit(500):Promise.resolve(EMPTY),
  canInventory?admin.from("inventory_batches").select("id,batch_number,quantity,expires_on").eq("workspace_id",workspaceId).gt("quantity",0).not("expires_on","is",null).lte("expires_on",new Date(Date.parse(today+"T00:00:00Z")+30*86400000).toISOString().slice(0,10)).limit(1000):Promise.resolve(EMPTY)
 ]);
 const results=[i,e,st,l,po,ta,ib];for(const result of results)if(result.error)throw result.error;
 const datasets=results.map(result=>result.data||[]);
 const limits=[1000,1500,1500,500,500,500,1000];
 const coverageLimited=role!=="admin"&&role!=="manager"||datasets.some((rows,index)=>rows.length>=limits[index]);
 const insights=buildWorkspaceOperationalInsights({
  asOf:today,invoices:datasets[0],expenses:datasets[1],stock:datasets[2],leads:datasets[3],
  purchaseOrders:datasets[4],leadActivities:datasets[5],inventoryBatches:datasets[6]
 });
 const {data:persisted,error:persistError}=await admin.rpc("persist_workspace_business_insights",{
  p_workspace_id:workspaceId,p_as_of:today,p_insights:insights,p_coverage_limited:coverageLimited
 });
 if(persistError)throw persistError;
 return {signals_persisted:Number(persisted?.active_written||0),resolved:Number(persisted?.resolved||0),coverage_limited:coverageLimited};
}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("Origin")||"";
 if(origin&&!ALLOWED_ORIGINS.has(origin))return new Response("Forbidden",{status:403,headers:corsHeaders(origin)});
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders(origin)});
 if(req.method!=="POST")return respond({error:"Method not allowed"},405,origin);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return respond({error:"Scheduler is not configured."},503,origin);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const today=new Date().toISOString().slice(0,10);
  const supplied=req.headers.get("x-cron-secret")||"";
  const {data:config,error:configError}=await admin.from("workspace_business_insights_cron_config").select("secret").eq("singleton",true).maybeSingle();
  const cronSecret=String(config?.secret||"");
  const cronAuthorized=!configError&&cronSecret.length>=32&&supplied.length>=32&&safeEqual(supplied,cronSecret);
  if(cronAuthorized){
   let scanned=0,signals=0,resolved=0,failed=0,offset=0;
   const errors:string[]=[];
   while(true){
    const {data:workspaces,error:workspaceError}=await admin.from("workspace_settings").select("workspace_id").order("workspace_id",{ascending:true}).range(offset,offset+499);
    if(workspaceError)throw workspaceError;
    const batch=workspaces||[];if(!batch.length)break;
    for(let index=0;index<batch.length;index+=10){
     const slice=batch.slice(index,index+10);
     const outcomes=await Promise.all(slice.map(async(workspace)=>{
      const workspaceId=String(workspace.workspace_id||"");if(!workspaceId)return {ok:true as const,signals_persisted:0,resolved:0};
      try{return {ok:true as const,...await scanWorkspace(admin,workspaceId,"admin",today)};}
      catch(error){return {ok:false as const,workspaceId,error:String((error as Error)?.message||"refresh failed")};}
     }));
     for(const outcome of outcomes){
      if(outcome.ok){scanned++;signals+=Number(outcome.signals_persisted||0);resolved+=Number(outcome.resolved||0);}
      else{failed++;errors.push(outcome.workspaceId.slice(0,40)+": "+outcome.error.slice(0,160));console.error("business insight workspace refresh failed",outcome.workspaceId,outcome.error);}
     }
    }
    offset+=batch.length;if(batch.length<500)break;
   }
   return respond({ok:failed===0,mode:"scheduled",as_of:today,workspaces_scanned:scanned,signals_persisted:signals,resolved,failed,errors:errors.slice(0,20)},200,origin);
  }

  const authorization=req.headers.get("Authorization")||"";
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||"";
  if(!authorization.startsWith("Bearer ")||!anonKey)return respond({error:"Unauthorized."},401,origin);
  const userClient=createClient(url,anonKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await userClient.auth.getUser();
  if(userError||!user)return respond({error:"Unauthorized."},401,origin);
  const body=await req.json().catch(()=>({}));
  const workspaceId=String(body?.workspace_id||"").trim();
  if(!workspaceId||workspaceId.length>200)return respond({error:"A valid workspace is required."},400,origin);
  const {data:membership,error:membershipError}=await admin.from("workspace_members").select("role,status").eq("workspace_id",workspaceId).eq("user_id",user.id).eq("status","active").maybeSingle();
  if(membershipError||!membership||!["admin","manager","accountant","storekeeper"].includes(String(membership.role)))
   return respond({error:"You do not have access to business insights in this workspace."},403,origin);
  const result=await scanWorkspace(admin,workspaceId,String(membership.role),today);
  return respond({ok:true,mode:"workspace",as_of:today,workspace_id:workspaceId,...result},200,origin);
 }catch(error){
  console.error("business insight sweep failed",(error as Error)?.message||"unknown");
  return respond({error:"Business insight refresh failed."},500,origin);
 }
});
