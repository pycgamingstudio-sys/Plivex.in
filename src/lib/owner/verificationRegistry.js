// Explicit coverage inventory; registration is not evidence of passing a test.
export const COUNTRIES = Object.freeze(["IN","US","GB","AE","CA","AU","SG"]);
export const PLANS = Object.freeze(["basic","pro","enterprise"]);
export const DEPARTMENTS = Object.freeze([
"Executive Overview","Live System Health","Deep Website Scanner","Button and Workflow Verification","Invoice and Financial Verification","AI Root Cause Detective","AI Repair Engineer","Security Operations Center","Database Inspector","API Diagnostics","Customer Management","Revenue and Subscription Intelligence","Global Country Operations","Nova AI Monitoring","GitHub and Deployment Center","Incident Management","Performance Intelligence","Audit Logs","Notification Center","System Configuration"
]);
export const PUBLIC_ROUTES = Object.freeze(["/","/pricing","/features","/about","/login","/register","/privacy-policy","/terms-of-service","/contact-us"]);
export const TEST_REGISTRY = Object.freeze([
...PUBLIC_ROUTES.map(path=>({id:"http:"+path,department:"Live System Health",environment:"production",expected:"Successful HTML response",readOnly:true})),
...COUNTRIES.flatMap(country=>PLANS.map(plan=>({id:"invoice:"+country+":"+plan,department:"Invoice and Financial Verification",country,plan,environment:"isolated",expected:"Deterministic invoice totals and lifecycle assertions",readOnly:false})))
]);
export function summarizeEvidence(registry, results, now=Date.now(), maxAge=3600000) {
 const latest=new Map();
 for(const row of results) {
  const timestamp=Date.parse(row.checkedAt);
  if(!Number.isFinite(timestamp)||timestamp>now||!["passed","failed"].includes(row.status)) continue;
  if(!latest.has(row.id)||timestamp>Date.parse(latest.get(row.id).checkedAt)) latest.set(row.id,row);
 }
 const entries=registry.map(test=>{
  const result=latest.get(test.id);
  const status=!result?"untested":now-Date.parse(result.checkedAt)>maxAge?"stale":result.status==="passed"?"verified healthy":"failed";
  return {...test,status,result:result||null};
 });
 const passed=entries.filter(x=>x.status==="verified healthy").length;
 const failed=entries.filter(x=>x.status==="failed").length;
 return {entries,passed,failed,total:entries.length,coverage:entries.length?(passed+failed)/entries.length:null,health:passed+failed?passed/(passed+failed):null};
}
