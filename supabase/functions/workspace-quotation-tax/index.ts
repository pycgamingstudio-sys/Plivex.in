import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { resolveSupabaseTaxRule } from "../_shared/tax/supabase-tax-rule-resolver.ts";
import { isDraftTaxRulesAllowed } from "../_shared/tax/draft-tax-policy.mjs";
import { calculateQuotationMoney } from "../_shared/tax/quotation-tax-math.mjs";
import { getTaxRateSource, resolveApiTaxRate } from "../_shared/tax/api-tax-source-router.mjs";

const ORIGINS = new Set(["https://plivex.in","https://www.plivex.in","https://plivex.netlify.app","https://plivex.pages.dev"]);
const allowed = (origin: string | null) => !origin || ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.plivex\.pages\.dev$/.test(origin);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin":origin && allowed(origin) ? origin : "https://plivex.in",
  "Vary":"Origin",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
});
const json = (body:unknown,status=200,origin:string|null=null) =>
  new Response(JSON.stringify(body),{status,headers:{...cors(origin),"Content-Type":"application/json","Cache-Control":"no-store"}});
const isObject = (value:unknown):value is Record<string,any> => !!value && typeof value==="object" && !Array.isArray(value);
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validDate=(value:unknown):value is string=>{
  if(typeof value!=="string"||!DATE.test(value))return false;
  const [year,month,day]=value.split("-").map(Number);
  if(year<1||month<1||month>12||day<1)return false;
  const leap=year%4===0&&(year%100!==0||year%400===0);
  return day<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
};
const safeMinor=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0&&Number(value)<=9000000000000000;

async function authenticate(req:Request,workspaceId:string){
  const authorization=req.headers.get("Authorization")||"";
  if(!authorization.startsWith("Bearer "))throw new Error("AUTH_REQUIRED");
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service)throw new Error("SERVICE_NOT_CONFIGURED");
  const authClient=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await authClient.auth.getUser();
  if(error||!user)throw new Error("AUTH_REQUIRED");
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile,error:profileError}=await admin.from("profiles").select("workspace_id,role").eq("id",user.id).maybeSingle();
  if(profileError||!profile?.workspace_id||String(profile.workspace_id)!==workspaceId)throw new Error("WORKSPACE_ACCESS_UNAVAILABLE");
  const [{data:settings,error:settingsError},{data:member,error:memberError},{data:business,error:businessError}]=await Promise.all([
    admin.from("workspace_settings").select("workspace_id,country_code,currency_code,created_by").eq("workspace_id",workspaceId).maybeSingle(),
    admin.from("workspace_members").select("role,status").eq("workspace_id",workspaceId).eq("user_id",user.id).eq("status","active").maybeSingle(),
    admin.from("business_profile").select("tax_jurisdiction_code,country_code").eq("workspace_id",workspaceId).maybeSingle(),
  ]);
  if(settingsError||memberError||businessError||!settings)throw new Error("WORKSPACE_ACCESS_UNAVAILABLE");
  const role=String(member?.role||profile.role||"");
  if(!["admin","manager","employee"].includes(role))throw new Error("QUOTATION_PERMISSION_REQUIRED");
  if(!member&&!(settings.created_by===user.id&&role==="admin"))throw new Error("WORKSPACE_MEMBERSHIP_REQUIRED");
  return {admin,authClient,user,settings,business,role};
}

Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin");
  if(!allowed(origin))return json({error:"Origin not allowed"},403,origin);
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors(origin)});
  if(req.method!=="POST")return json({error:"Method not allowed"},405,origin);
  try{
    const declared=Number(req.headers.get("content-length")||0);
    if(declared>64*1024)return json({error:"Request too large"},413,origin);
    const raw=await req.text();
    if(new TextEncoder().encode(raw).byteLength>64*1024)return json({error:"Request too large"},413,origin);
    let body:Record<string,any>;
    try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400,origin);}
    if(!isObject(body)||!["calculate","confirm"].includes(String(body.action)))return json({error:"Unsupported quotation tax action"},400,origin);
    if(typeof body.workspace_id!=="string"||body.workspace_id.length<1||body.workspace_id.length>128
      ||!validDate(body.issue_date)||!Array.isArray(body.items)||body.items.length<1||body.items.length>100
      ||!safeMinor(body.discount_minor)||!safeMinor(body.shipping_minor))
      return json({error:"Quotation tax inputs are invalid"},400,origin);
    const {admin,authClient,settings,business}=await authenticate(req,body.workspace_id);
    const countryCode=String(settings.country_code||"").toUpperCase();
    const currencyCode=String(settings.currency_code||"").toUpperCase();
    if(!["IN","US","GB","AE","CA","AU","SG"].includes(countryCode)||!/^[A-Z]{3}$/.test(currencyCode))
      return json({error:"Main Workspace country or currency is not supported"},409,origin);
    if(body.currency_code!==currencyCode)return json({error:"Quotation currency must match the Main Workspace base currency"},422,origin);

    let confirmationFingerprint="";
    if(body.action==="confirm"){
      const validDesign=typeof body.design==="string"&&/^[a-z0-9_-]{1,40}$/.test(body.design);
      if(!UUID.test(String(body.confirmation_key||"").trim())||typeof body.quotation_number!=="string"||!/^QTN-[A-Z0-9-]{4,40}$/i.test(body.quotation_number)||typeof body.client_name!=="string"||!body.client_name.trim()||body.client_name.length>160||typeof body.client_email!=="string"||body.client_email.length>254||!Array.isArray(body.document_items)||body.document_items.length!==body.items.length||!isObject(body.tax_context)||typeof body.terms!=="string"||body.terms.length>4000||typeof body.notes!=="string"||body.notes.length>4000||typeof body.signature!=="string"||body.signature.length>250000||typeof body.bank!=="string"||body.bank.length>500||!validDesign){
        return json({error:"Quotation confirmation details are invalid"},400,origin);
      }
    }
    for(const [index,item] of body.items.entries()){
      const quantity=Number(item?.quantity),unitPrice=item?.unit_price_minor;
      if(!isObject(item)||typeof item.description!=="string"||!item.description.trim()||item.description.length>500
        ||!Number.isFinite(quantity)||quantity<=0||quantity>1000000
        ||Math.abs(Math.round(quantity*10000)-quantity*10000)>1e-7||!safeMinor(unitPrice))
        return json({error:`Quotation line ${index+1} has invalid values`},400,origin);
    }
    if(body.action==="confirm"){
      for(const [index,item] of body.document_items.entries()){
        const source=body.items[index];
        const rateMinor=Math.round(Number(item?.rate)*100);
        if(!isObject(item)||typeof item.description!=="string"||item.description.trim()!==String(source.description).trim()
          ||!Number.isFinite(Number(item.quantity))||Number(item.quantity)!==Number(source.quantity)
          ||!Number.isSafeInteger(rateMinor)||rateMinor!==source.unit_price_minor){
          return json({error:`Quotation document line ${index+1} does not match the confirmed tax line`},422,origin);
        }
      }
      const normalized={
        workspaceId:body.workspace_id,quotationNumber:body.quotation_number,
        clientName:body.client_name.trim(),clientEmail:body.client_email.trim().toLowerCase(),
        issueDate:body.issue_date,currencyCode:body.currency_code,items:body.items,
        documentItems:body.document_items,discountMinor:body.discount_minor,shippingMinor:body.shipping_minor,
        shippingTaxable:body.shipping_taxable,shippingConfirmed:body.shipping_taxability_confirmed,
        taxJurisdictionId:body.tax_jurisdiction_id||null,taxCity:body.tax_city||null,
        taxCounty:body.tax_county||null,taxPostalCode:body.tax_postal_code||null,
        collectionObligationAttested:body.collection_obligation_attested===true,
        nexusConfirmed:body.nexus_confirmed===true,productTaxabilityConfirmed:body.product_taxability_confirmed===true,
        taxTreatment:body.tax_treatment||null,taxCategoryId:body.tax_category_id||null,
        taxTreatmentConfirmed:body.tax_treatment_confirmed===true,taxContext:body.tax_context,
        terms:body.terms,notes:body.notes,bank:body.bank,signature:body.signature,design:body.design
      };
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(normalized)));
      confirmationFingerprint=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
      const {data:existing,error:existingError}=await authClient.from("quotations").select("*")
        .eq("workspace_id",body.workspace_id).eq("tax_confirmation_key",body.confirmation_key).maybeSingle();
      if(existingError)return json({error:"Could not verify quotation confirmation status"},503,origin);
      if(existing){
        if(existing.tax_estimate?.confirmationFingerprint!==confirmationFingerprint)
          return json({error:"This confirmation key was already used for different quotation details"},409,origin);
        return json({ok:true,duplicate:true,quotation:existing},200,origin);
      }
    }
    const regional=countryCode==="US"||countryCode==="CA";
    const jurisdictionId=regional
      ? String(body.tax_jurisdiction_id||business?.tax_jurisdiction_code||"").trim().toUpperCase()
        .replace(new RegExp("^"+countryCode+"-"),"")
      : countryCode;
    if(regional&&!/^[A-Z]{2}$/.test(jurisdictionId))
      return json({error:"Enter the customer state or province for this quotation"},422,origin);
    if(countryCode==="US"&&(!String(body.tax_county||"").trim()||!String(body.tax_city||"").trim()
      ||!String(body.tax_postal_code||body.destination_postal_code||"").trim()
      ||body.collection_obligation_attested!==true||body.nexus_confirmed!==true||body.product_taxability_confirmed!==true))
      return json({error:"US tax estimates require destination city, county and ZIP plus explicit nexus, product-taxability and collection-obligation confirmations",code:"US_TAX_CONFIRMATIONS_REQUIRED"},422,origin);
    if(countryCode==="CA"&&body.collection_obligation_attested!==true)
      return json({error:"Confirm the GST/HST collection obligation for the selected destination province",code:"COLLECTION_OBLIGATION_ATTESTATION_REQUIRED"},422,origin);
    if(body.shipping_minor>0 && (typeof body.shipping_taxable!=="boolean" || body.shipping_taxability_confirmed!==true))
      return json({error:"Confirm whether shipping is taxable for this destination and supply before calculating quotation tax.",code:"SHIPPING_TAXABILITY_CONFIRMATION_REQUIRED"},422,origin);
    const shippingTaxable=body.shipping_minor>0 && body.shipping_taxable===true;
    const taxCode=String(body.tax_code||"").trim();
    const treatment=String(body.tax_treatment||(taxCode==="GST_0"?"zero-rated":taxCode==="GST_5"?"reduced":"standard")).replace("standard-rated","standard");
    const taxCategoryId=typeof body.tax_category_id==="string"?body.tax_category_id.trim():"";
    if(treatment==="reverse-charge")
      return json({error:"Reverse-charge quotations require recipient evidence and a dedicated recipient-tax disclosure. Use invoice review; this estimate endpoint will not add recipient tax to the seller's payable total.",code:"REVERSE_CHARGE_QUOTATION_REVIEW_REQUIRED"},422,origin);
    if(countryCode!=="IN" && body.tax_treatment_confirmed!==true)
      return json({error:"Confirm the tax treatment for every quotation line before calculating tax.",code:"TAX_TREATMENT_CONFIRMATION_REQUIRED"},422,origin);
    if(countryCode!=="IN" && ((treatment==="standard" && taxCategoryId!=="standard-rated") || (treatment!=="standard" && !taxCategoryId)))
      return json({error:"Select the exact supported product/service tax category; Plivex will not infer it.",code:"TAX_CATEGORY_CONFIRMATION_REQUIRED"},422,origin);
    const authorization=req.headers.get("Authorization")||"";
    const supabaseUrl=Deno.env.get("SUPABASE_URL")||"";
    const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||"";
    const taxRateSource=getTaxRateSource(countryCode);
    const apiResolution=taxRateSource==="api"?await resolveApiTaxRate({
      supabaseUrl,anonKey,authorization,countryCode,currencyCode,jurisdictionId,
      invoiceDate:body.issue_date,
      postalCode:body.tax_postal_code||body.destination_postal_code||null,
      treatment,
      taxCategoryId:taxCategoryId||null,
      nexusConfirmed:body.nexus_confirmed===true,
      productTaxabilityConfirmed:body.product_taxability_confirmed===true,
    }):null;
    const resolved=apiResolution?{
      ok:true as const,mode:"verified" as const,
      rule:{
        id:apiResolution.component.id,version:"provider-api",countryCode,currencyCode,jurisdictionId,
        treatment,taxCategoryId:taxCategoryId||null,
        effectiveFrom:apiResolution.effectiveFrom||body.issue_date,effectiveTo:apiResolution.effectiveTo||null,source:apiResolution.component.source,
        reviewedOn:null,reviewedBy:null,status:"verified",components:apiResolution.components,
      },
    }:await resolveSupabaseTaxRule(admin,{
      countryCode,jurisdictionId,invoiceDate:body.issue_date,treatment,taxCode:taxCode||null,
      taxCategoryId:typeof body.tax_category_id==="string"?body.tax_category_id:null,
    },isDraftTaxRulesAllowed(Deno.env.get("ALLOW_DRAFT_TAX_RULES")));
    if(!resolved.ok)return json({error:resolved.message||"No effective verified tax rule is available",code:resolved.code},422,origin);
    let components=resolved.rule.components;
    const baselineOnly=components.length>0&&components.every((component:any)=>component.baselineOnly===true);
    const baselineEstimate=baselineOnly&&!["IN","AE","SG"].includes(countryCode);
    if(countryCode==="IN"){
      const supply=String(body.india_supply_type||"").toUpperCase();
      const totalRateBps=components.reduce((sum:number,component:any)=>sum+component.rateBps,0);
      if(supply==="INTRA"){
        if(totalRateBps%2!==0)return json({error:"This GST rate cannot be split evenly into CGST and SGST"},422,origin);
        components=[
          {id:"CGST",name:"CGST",rateBps:totalRateBps/2,source:resolved.rule.source,baselineOnly},
          {id:"SGST",name:"SGST",rateBps:totalRateBps/2,source:resolved.rule.source,baselineOnly},
        ];
      }else if(supply==="INTER"){
        components=[{id:"IGST",name:"IGST",rateBps:totalRateBps,source:resolved.rule.source,baselineOnly}];
      }else return json({error:"Choose same-state CGST + SGST or inter-state IGST supply"},422,origin);
    }
    let money;
    try{
      money=calculateQuotationMoney({
        items:body.items,discountMinor:body.discount_minor,
        shippingMinor:body.shipping_minor,shippingTaxable,components,
      });
    }catch(error){
      const code=error instanceof Error?error.message:"quotation_money_calculation_failed";
      const messages:Record<string,string>={
        quotation_discount_exceeds_subtotal:"Quotation discount cannot exceed its subtotal",
        quotation_subtotal_exceeds_limit:"Quotation subtotal exceeds supported limits",
        quotation_tax_exceeds_limit:"Quotation tax exceeds supported limits",
        quotation_total_exceeds_limit:"Quotation total exceeds supported limits",
      };
      return json({error:messages[code]||"Quotation amounts or tax components are invalid",code},422,origin);
    }
    const {subtotalMinor,taxableMinor,taxMinor,totalMinor,totalRateBps}=money;
    const taxSnapshot={
      countryCode,currencyCode,jurisdictionId,ruleId:resolved.rule.id,version:resolved.rule.version,
      effectiveFrom:resolved.rule.effectiveFrom,effectiveTo:resolved.rule.effectiveTo,
      treatment,taxCategoryId:taxCategoryId||null,taxTreatmentConfirmed:body.tax_treatment_confirmed===true,
      components,shippingTaxable,shippingTaxabilityConfirmed:body.shipping_taxability_confirmed===true,
      status:baselineEstimate?"baseline_estimate":resolved.mode,baselineOnly,
      disclosure:baselineEstimate
        ?countryCode==="US"
          ?"TaxAutomator ZIP-level estimate only; city/county/special-district rates and product taxability are not independently determined by this provider."
          :"Baseline provider/database rate only; local and product-specific tax treatment may be incomplete."
        :shippingTaxable?"Shipping taxability was explicitly confirmed by the workspace; verify the jurisdiction's treatment.":null,
      taxableMinor,taxMinor,totalRateBps,
      source:resolved.rule.source,sourceAuthority:resolved.rule.sourceAuthority||null,
      reviewedOn:resolved.rule.reviewedOn||null,reviewedBy:resolved.rule.reviewedBy||null,
      scope:resolved.rule.scope||null,coverage:resolved.rule.coverage||null,
      destinationJurisdiction:countryCode==="US"?{
        state:jurisdictionId,city:String(body.tax_city||"").trim(),
        county:String(body.tax_county||"").trim(),
        postalCode:String(body.tax_postal_code||body.destination_postal_code||"").trim(),
      }:null,
      apiRateSource:apiResolution?.provider||null,apiSourceUpdatedAt:apiResolution?.sourceUpdatedAt||null,
      apiCacheStatus:apiResolution?.cacheStatus||null,apiCacheDegraded:apiResolution?.degraded===true,indiaSupplyType:countryCode==="IN"?body.india_supply_type:null,
      calculatedAt:new Date().toISOString(),
    };
    if(body.action==="confirm"){
      const taxEstimate={rule:taxSnapshot,subtotalMinor,discountMinor:body.discount_minor,shippingMinor:body.shipping_minor,taxMinor,totalMinor,taxContext:body.tax_context,confirmationFingerprint};
      const values={
        workspace_id:body.workspace_id,number:body.quotation_number,client_name:body.client_name.trim(),
        client_email:body.client_email.trim().toLowerCase(),date:body.issue_date,total:totalMinor/100,
        currency_code:currencyCode,status:"sent",tax_rate:totalRateBps/100,tax_estimate:taxEstimate,
        items:body.document_items,notes:body.notes,terms:body.terms,bank:body.bank,
        signature:body.signature,design:body.design,tax_confirmation_key:body.confirmation_key
      };
      const {data:quotation,error:saveError}=await authClient.from("quotations").insert(values).select("*").single();
      if(saveError){
        if(saveError.code==="23505"){
          const {data:existing}=await authClient.from("quotations").select("*")
            .eq("workspace_id",body.workspace_id).eq("tax_confirmation_key",body.confirmation_key).maybeSingle();
          if(existing?.tax_estimate?.confirmationFingerprint===confirmationFingerprint)
            return json({ok:true,duplicate:true,quotation:existing},200,origin);
          return json({error:"This quotation confirmation conflicts with an existing record"},409,origin);
        }
        console.error("quotation confirmation persistence failed",{code:saveError.code});
        return json({error:"Tax was calculated but the quotation could not be finalized. No quotation was saved; retry confirmation."},503,origin);
      }
      return json({ok:true,duplicate:false,quotation},200,origin);
    }
    return json({ok:true,country_code:countryCode,currency_code:currencyCode,jurisdiction_id:jurisdictionId,
      subtotal_minor:subtotalMinor,discount_minor:body.discount_minor,shipping_minor:body.shipping_minor,
      taxable_minor:taxableMinor,tax_minor:taxMinor,tax_rate_bps:totalRateBps,total_minor:totalMinor,
      tax_snapshot:taxSnapshot,components,status:baselineEstimate?"baseline_estimate":resolved.mode},200,origin);
  }catch(error){
    const message=error instanceof Error?error.message:"Unexpected quotation tax error";
    const status=message==="AUTH_REQUIRED"?401:
      ["QUOTATION_PERMISSION_REQUIRED","WORKSPACE_MEMBERSHIP_REQUIRED","WORKSPACE_ACCESS_UNAVAILABLE"].includes(message)?403:503;
    return json({error:message},status,origin);
  }
});
