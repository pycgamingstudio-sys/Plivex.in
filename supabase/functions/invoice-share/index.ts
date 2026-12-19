import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { sanitizePublicInvoice } from "../_shared/public-invoice-sanitizer.mjs";
import { sanitizeQuotationShare } from "./quotation.mjs";
import { isShareLinkOwner } from "./authorization.mjs";
const ORIGINS = new Set(["https://plivex.in", "https://www.plivex.in", "https://plivex.netlify.app"]);
const allowed = (o: string | null) => !o || ORIGINS.has(o);
const cors = (o: string | null) => ({ "Access-Control-Allow-Origin": o && allowed(o) ? o : "https://plivex.in", "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" });
const json = (b: unknown, s: number, o: string | null) => new Response(JSON.stringify(b), { status:s, headers:{...cors(o),"Content-Type":"application/json","Cache-Control":"no-store"} });
const sha256 = async (value:string) => { const bytes = new TextEncoder().encode(value); const digest = await crypto.subtle.digest("SHA-256",bytes); return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join(""); };
const token = () => { const bytes = crypto.getRandomValues(new Uint8Array(32)); return [...bytes].map(v=>v.toString(16).padStart(2,"0")).join(""); };
export async function handleInvoiceShare(req: Request, connect = createClient) {
 const origin=req.headers.get("origin"); if(!allowed(origin)) return json({error:"Origin not allowed"},403,origin);
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors(origin)});
 if(req.method!=="POST") return json({error:"Method not allowed"},405,origin);
 const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service) return json({error:"Invoice sharing is not configured."},503,origin);
 try {
  const rawBody=await req.text();
  if (new TextEncoder().encode(rawBody).byteLength > 65536) return json({error:"Request is too large."},413,origin);
  const body=JSON.parse(rawBody); const action=String(body?.action||"");
  const admin=connect(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  if(action==="public_view"||action==="track") {
   const raw=String(body.token||""); if(!/^[a-f0-9]{64}$/.test(raw)) return json({error:"This invoice link is invalid or unavailable."},404,origin);
   const hash=await sha256(raw);
   const {data:link,error:linkError}=await admin.from("invoice_share_links").select("id,invoice_id,workspace_id,created_by,expires_at,revoked_at,quotation_snapshot").eq("token_hash",hash).maybeSingle();
   if(linkError||!link||link.revoked_at||new Date(link.expires_at)<=new Date()) return json({error:"This invoice link has expired or was revoked."},404,origin);
   const {data:allowedRequest,error:limitError}=await admin.rpc("consume_invoice_share_rate_limit",{
    p_share_link_id:link.id,
    p_action:action,
    p_max_requests:action==="track"?30:60,
   });
   if(limitError){console.error("invoice share rate limit unavailable");return json({error:"Invoice link is temporarily unavailable. Please try again shortly."},503,origin);}
   if(!allowedRequest)return json({error:"Too many requests for this invoice link. Please try again in a minute."},429,origin);
   if(action==="track") {
    const event=body.event==="download"?"download":"view";
    const rpc=event==="download"?"increment_invoice_share_download":"record_invoice_share_view";
    const {error}=await admin.rpc(rpc,{share_link_id:link.id});
    if(error){console.error("invoice share tracking failed");return json({error:"Could not record invoice activity."},503,origin);}
    return json({ok:true},200,origin);
   }
   if (!link.invoice_id && link.quotation_snapshot) {
    const {error}=await admin.rpc("record_invoice_share_view",{share_link_id:link.id});
    if(error) return json({error:"Could not load quote activity."},503,origin);
    return json({quotation:link.quotation_snapshot},200,origin);
   }
   const [{data:invoice,error:invoiceError},{data:workspace},{data:creator}]=await Promise.all([
    admin.from("invoices").select("number,client_name,business_name,issue_date,due_date,currency,status,is_draft,subtotal,discount,tax_value,cgst,sgst,igst,total,invoice_snapshot,invoice_items(id,description,quantity,rate)").eq("id",link.invoice_id).eq("workspace_id",link.workspace_id).maybeSingle(),
    admin.from("workspace_settings").select("*").eq("workspace_id",link.workspace_id).maybeSingle(),
    admin.from("profiles").select("locale_code,country_code").eq("id",link.created_by).maybeSingle(),
   ]);
   if(invoiceError||!invoice) return json({error:"Invoice is no longer available."},404,origin);
   const {error:viewError}=await admin.rpc("record_invoice_share_view",{share_link_id:link.id});
   if(viewError){console.error("invoice share view tracking failed");return json({error:"Could not load invoice activity."},503,origin);}
   const workspaceLocaleCode=workspace?.locale_code||workspace?.default_locale||creator?.locale_code||"en";
   const workspaceCountryCode=workspace?.default_country||workspace?.country_code||creator?.country_code||"IN";
   return json({invoice:sanitizePublicInvoice(invoice),workspaceLocaleCode,workspaceCountryCode},200,origin);
  }
  const authorization=req.headers.get("Authorization");
  if(!authorization?.startsWith("Bearer ")) return json({error:"Please sign in."},401,origin);
  const userClient=connect(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await userClient.auth.getUser();
  if(authError||!user) return json({error:"Please sign in again."},401,origin);
  if(action==="create") {
   const invoiceId=String(body.invoiceId||""); if(!/^[0-9a-f-]{36}$/i.test(invoiceId)) return json({error:"Invalid invoice."},400,origin);
   const {data:profile,error:profileError}=await admin.from("profiles").select("workspace_id,role").eq("id",user.id).maybeSingle();
   if(profileError||!profile?.workspace_id||!["admin","manager","accountant"].includes(String(profile.role||"").toLowerCase())) return json({error:"You do not have permission to create invoice share links."},403,origin);
   const {data:invoice,error}=await userClient.from("invoices").select("id,workspace_id,is_draft,status").eq("id",invoiceId).maybeSingle();
   if(error||!invoice||invoice.workspace_id!==profile.workspace_id) return json({error:"Invoice not found or access denied."},404,origin);
   if(invoice.is_draft||["draft","cancelled","canceled","void"].includes(String(invoice.status||"").toLowerCase())) return json({error:"Only issued, payable invoices can be shared."},409,origin);
   const raw=token(), hash=await sha256(raw);
   const {error:insertError}=await admin.from("invoice_share_links").insert({invoice_id:invoice.id,workspace_id:invoice.workspace_id,created_by:user.id,token_hash:hash});
   if(insertError) { console.error("share link insert failed"); return json({error:"Could not create invoice link."},500,origin); }
   return json({url:"https://plivex.in/i/"+raw,expiresInDays:30},200,origin);
  }
  if (action === "create_quotation") {
   const {data:profile,error:profileError}=await admin.from("profiles").select("workspace_id").eq("id",user.id).maybeSingle();
   const workspaceId=profile?.workspace_id;
   if (profileError || !workspaceId) return json({error:"Quotation sharing requires an active workspace."},403,origin);
   const [{data:permitted,error:permissionError},{data:scoped,error:scopeError},{data:settings,error:settingsError}]=await Promise.all([
    admin.rpc("main_workspace_user_has_permission",{p_workspace_id:workspaceId,p_user_id:user.id,p_permission_key:"invoice.create"}),
    admin.rpc("main_workspace_user_can_access_scope",{p_workspace_id:workspaceId,p_user_id:user.id,p_scope_type:"workspace",p_scope_id:"*"}),
    admin.from("workspace_settings").select("*").eq("workspace_id",workspaceId).maybeSingle(),
   ]);
   if (permissionError || scopeError || settingsError || !permitted || !scoped || !settings) return json({error:"Quotation sharing is not allowed."},403,origin);
   let input=body.quotation;
   if (body.quotationId) {
    if (!/^[0-9a-f-]{36}$/i.test(body.quotationId) || !settings.legacy_global_workspace_id) return json({error:"Invalid quotation."},400,origin);
    const records=admin.schema("global");
    const target=settings.legacy_global_workspace_id;
    const [{data:quote,error:quoteError},{data:items,error:itemsError}]=await Promise.all([
     records.from("quotations").select("quotation_number,issue_date,valid_until,currency_code,subtotal_minor,discount_minor,tax_minor,total_including_tax_minor,total_minor,notes,client_id")
      .eq("workspace_id",target).eq("id",body.quotationId).maybeSingle(),
     records.from("quotation_items").select("description,quantity,unit_price_minor").eq("workspace_id",target).eq("quotation_id",body.quotationId).order("sort_order").limit(101),
    ]);
    if (quoteError || itemsError || !quote || !items) return json({error:"Quotation not found or access denied."},404,origin);
    const [{data:business},{data:client}]=await Promise.all([
     records.from("workspaces").select("name").eq("id",target).maybeSingle(),
     quote.client_id ? records.from("clients").select("name").eq("id",quote.client_id).eq("workspace_id",target).maybeSingle() : {data:null},
    ]);
    input={number:quote.quotation_number,date:quote.issue_date,validUntil:quote.valid_until,currency:quote.currency_code,
     subtotal:Number(quote.subtotal_minor)/100,discount:Number(quote.discount_minor)/100,tax:Number(quote.tax_minor || 0)/100,
     total:Number(quote.total_including_tax_minor ?? quote.total_minor)/100,notes:quote.notes,businessName:business?.name,clientName:client?.name,
     items:items.map(item=>({description:item.description,quantity:item.quantity,rate:Number(item.unit_price_minor)/100}))};
   } else if (input?.currency !== settings.currency_code) {
    return json({error:"Quotation currency does not match this workspace."},400,origin);
   }
   const sanitized=sanitizeQuotationShare(input);
   if (!sanitized) return json({error:"Quotation details are invalid."},400,origin);
   const snapshot={...sanitized,workspaceLocaleCode:settings.locale_code||settings.default_locale||"en",workspaceCountryCode:settings.default_country||settings.country_code||"IN"};
   const raw=token(), hash=await sha256(raw);
   const {error}=await admin.from("invoice_share_links").insert({workspace_id:workspaceId,created_by:user.id,token_hash:hash,quotation_snapshot:snapshot});
   if (error) return json({error:"Could not create quotation link."},500,origin);
   return json({url:"https://plivex.in/i/"+raw,expiresInDays:30},200,origin);
  }
  if(action==="list") {
   const {data:links,error}=await admin.from("invoice_share_links").select("id,invoice_id,created_at,expires_at,revoked_at,last_viewed_at,view_count,download_count,quotation_snapshot,invoices(number,client_name,total,currency)").eq("created_by",user.id).order("created_at",{ascending:false}).limit(100);
   if(error) { console.error("share link list failed"); return json({error:"Could not load shared invoices."},500,origin); }
   return json({links:(links||[]).map(({quotation_snapshot, ...link})=>quotation_snapshot ? {
    ...link, quotation:{number:quotation_snapshot.number,client_name:quotation_snapshot.clientName,total:quotation_snapshot.total,currency:quotation_snapshot.currency},
   } : link)},200,origin);
  }
  if(action==="revoke") {
   const linkId=String(body.linkId||""); if(!/^[0-9a-f-]{36}$/i.test(linkId)) return json({error:"Invalid share link."},400,origin);
   const {data:link}=await admin.from("invoice_share_links").select("id,created_by").eq("id",linkId).maybeSingle();
   if(!isShareLinkOwner(link,user.id)) return json({error:"Share link not found."},404,origin);
   const {error}=await admin.from("invoice_share_links").update({revoked_at:new Date().toISOString()}).eq("id",linkId);
   if(error) return json({error:"Could not revoke link."},500,origin);
   return json({ok:true},200,origin);
  }
  return json({error:"Unsupported action."},400,origin);
 } catch { console.error("invoice-share request failed"); return json({error:"Invoice sharing failed. Please try again."},500,origin); }
}

Deno.serve(request => handleInvoiceShare(request));
