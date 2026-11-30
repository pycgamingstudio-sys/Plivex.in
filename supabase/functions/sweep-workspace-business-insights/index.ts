import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { buildWorkspaceOperationalInsights } from "../_shared/operational-insights.mjs";

const safeEqual=(left:string,right:string)=>{
 if(left.length!==right.length)return false;
 let difference=0;for(let index=0;index<left.length;index++)difference|=left.charCodeAt(index)^right.charCodeAt(index);
 return difference===0;
};
const dateDaysAgo=(days:number)=>{const d=new Date();d.setUTCDate(d.getUTCDate()-days);return d.toISOString().slice(0,10);};
const EMPTY={data:[],error:null};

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
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405});
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return Response.json({error:"Scheduler is not configured."},{status:503});
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const today=new Date().toISOString().slice(0,10);
  const supplied=req.headers.get("x-cron-secret")||"";
  const {data:config,error:configError}=await admin.from("workspace_business_insights_cron_config").select("secret").eq("singleton",true).maybeSingle();
  const cronAuthorized=!configError&&Boolean(config?.secret)&&supplied.length>=32&&safeEqual(supplied,config.secret);
  if(cronAuthorized){
   let scanned=0,signals=0,resolved=0,failed=0,offset=0;
   const errors:string[]=[];
   while(true){
    const {data:workspaces,error:workspaceError}=await admin.from("workspace_settings").select("workspace_id").order("workspace_id",{ascending:true}).range(offset,offset+499);
    if(workspaceError)throw workspaceError;
    const batch=workspaces||[];if(!batch.length)break;
    for(const workspace of batch){
     const workspaceId=String(workspace.workspace_id||"");if(!workspaceId)continue;
     try{const result=await scanWorkspace(admin,workspaceId,"admin",today);scanned++;signals+=result.signals_persisted;resolved+=result.resolved;}
     catch(error){failed++;errors.push(workspaceId.slice(0,40)+": "+String((error as Error)?.message||"refresh failed").slice(0,160));console.error("business insight workspace refresh failed",workspaceId,(error as Error)?.message||"unknown");}
    }
    offset+=batch.length;if(batch.length<500)break;
   }
   return Response.json({ok:failed===0,mode:"scheduled",as_of:today,workspaces_scanned:scanned,signals_persisted:signals,resolved,failed,errors:errors.slice(0,20)});
  }

  const authorization=req.headers.get("Authorization")||"";
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||"";
  if(!authorization.startsWith("Bearer ")||!anonKey)return Response.json({error:"Unauthorized."},{status:401});
  const userClient=createClient(url,anonKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await userClient.auth.getUser();
  if(userError||!user)return Response.json({error:"Unauthorized."},{status:401});
  const body=await req.json().catch(()=>({}));
  const workspaceId=String(body?.workspace_id||"").trim();
  if(!workspaceId||workspaceId.length>200)return Response.json({error:"A valid workspace is required."},{status:400});
  const {data:membership,error:membershipError}=await admin.from("workspace_members").select("role,status").eq("workspace_id",workspaceId).eq("user_id",user.id).eq("status","active").maybeSingle();
  if(membershipError||!membership||!["admin","manager","accountant","storekeeper"].includes(String(membership.role)))
   return Response.json({error:"You do not have access to business insights in this workspace."},{status:403});
  const result=await scanWorkspace(admin,workspaceId,String(membership.role),today);
  return Response.json({ok:true,mode:"workspace",as_of:today,workspace_id:workspaceId,...result});
 }catch(error){
  console.error("business insight sweep failed",(error as Error)?.message||"unknown");
  return Response.json({error:"Business insight refresh failed."},{status:500});
 }
});
