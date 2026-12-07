import test from "node:test";
import assert from "node:assert/strict";
import { collectDeploymentReport } from "./owner-deployment-center-scan.mjs";
import { validateOwnerDeploymentReport } from "../supabase/functions/_shared/owner-controls-evidence.mjs";
import { readFile } from "node:fs/promises";

const WORKFLOW_NAMES = [
  "CI","CodeQL Security Analysis","Deploy Plivex to Cloudflare Worker",
  "Owner health scan","Owner browser rendering scan",
  "Owner seven-country tax and currency regression","AGTI official tax source watch"
];

function fakeFetcher({now=Date.parse("2026-12-07T12:00:00.000Z"),deploymentVersions=[{version_id:"v1",percentage:100}],ciConclusion="success",staleCountry=false}={}) {
  const iso=(offset)=>new Date(now-offset).toISOString();
  const workflows=WORKFLOW_NAMES.map((name,index)=>({id:index+1,name}));
  return async (input) => {
    const url=String(input);
    let payload;
    if(url.includes("/commits/main")) payload={sha:"main-sha"};
    else if(url.includes("/actions/workflows?")) payload={workflows};
    else if(url.includes("/actions/workflows/")){
      const id=Number(new URL(url).pathname.split("/").slice(-2)[0]);
      const name=WORKFLOW_NAMES[id-1];
      const offset=name==="Owner health scan"?5*60_000:name==="Owner browser rendering scan"?30*60_000:name==="Owner seven-country tax and currency regression"?(staleCountry?30*60*60_000:60*60_000):60_000;
      payload={workflow_runs:[{
        id:100+id,status:"completed",conclusion:name==="CI"?ciConclusion:"success",
        head_sha:"main-sha",html_url:"https://github.com/example/run",
        created_at:iso(2*60_000),updated_at:iso(offset)
      }]};
    } else if(url.includes("/deployments?")) payload={result:{deployments:[{
      id:"deployment-1",created_on:iso(60_000),source:"wrangler",strategy:"percentage",
      versions:deploymentVersions
    }]}};
    else if(url.includes("/versions/")) payload={result:{number:956,metadata:{created_on:iso(60_000)}}};
    else if(url==="https://plivex.in") return {ok:true,status:200};
    else throw new Error("Unexpected mock URL "+url);
    return {ok:true,status:200,json:async()=>payload};
  };
}

test("reports healthy when GitHub main workflows and the active Cloudflare version are verified",async()=>{
  const now=Date.parse("2026-12-07T12:00:00.000Z");
  const report=await collectDeploymentReport({
    repository:"pycgamingstudio-sys/Plivex.in",githubToken:"github-test",
    cloudflareToken:"cloudflare-test",cloudflareAccountId:"account-test",
    now,fetcher:fakeFetcher({now})
  });
  assert.equal(report.status,"Verified healthy");
  assert.equal(report.workflowResults.length,7);
  assert.equal(report.cloudflare.activeVersionNumber,956);
  assert.equal(report.cloudflare.trafficPercentage,100);
  assert.equal(report.live.httpStatus,200);
  assert.equal(JSON.stringify(report).includes("cloudflare-test"),false);
});

test("degrades when active Worker traffic is split or a scheduled check is stale",async()=>{
  const now=Date.parse("2026-12-07T12:00:00.000Z");
  const split=await collectDeploymentReport({
    repository:"pycgamingstudio-sys/Plivex.in",githubToken:"github-test",
    cloudflareToken:"cloudflare-test",cloudflareAccountId:"account-test",
    now,fetcher:fakeFetcher({now,deploymentVersions:[{version_id:"v1",percentage:50},{version_id:"v2",percentage:50}]})
  });
  assert.equal(split.status,"Degraded");
  const stale=await collectDeploymentReport({
    repository:"pycgamingstudio-sys/Plivex.in",githubToken:"github-test",
    cloudflareToken:"cloudflare-test",cloudflareAccountId:"account-test",
    now,fetcher:fakeFetcher({now,staleCountry:true})
  });
  assert.equal(stale.status,"Degraded");
  assert.equal(stale.workflowResults.find((item)=>item.name==="Owner seven-country tax and currency regression").status,"Stale");
});

test("fails when a required CI workflow fails",async()=>{
  const now=Date.parse("2026-12-07T12:00:00.000Z");
  const report=await collectDeploymentReport({
    repository:"pycgamingstudio-sys/Plivex.in",githubToken:"github-test",
    cloudflareToken:"cloudflare-test",cloudflareAccountId:"account-test",
    now,fetcher:fakeFetcher({now,ciConclusion:"failure"})
  });
  assert.equal(report.status,"Failed");
});

test("deployment report validator rejects inconsistent or untrusted deployment evidence",async()=>{
  const now=Date.parse("2026-12-07T12:00:00.000Z");
  const report=await collectDeploymentReport({
    repository:"pycgamingstudio-sys/Plivex.in",githubToken:"github-test",
    cloudflareToken:"cloudflare-test",cloudflareAccountId:"account-test",
    now,fetcher:fakeFetcher({now})
  });
  assert.equal(validateOwnerDeploymentReport(report,now+1000).valid,true);
  const altered={...report,cloudflare:{...report.cloudflare,trafficPercentage:50}};
  assert.equal(validateOwnerDeploymentReport(altered,now+1000).valid,false);
  const duplicate={...report,workflowResults:[...report.workflowResults,report.workflowResults[0]]};
  assert.equal(validateOwnerDeploymentReport(duplicate,now+1000).valid,false);
});

test("owner deployment dashboard action is protected and the UI reports actual Cloudflare evidence",async()=>{
  const [handler,controls]=await Promise.all([
    readFile(new URL("../supabase/functions/owner-controls/index.ts",import.meta.url),"utf8"),
    readFile(new URL("../src/pages/Controls.jsx",import.meta.url),"utf8")
  ]);
  const ownerCheck=handler.indexOf("const access = evaluateOwnerControlsAccess");
  const action=handler.indexOf('body.action === "deployment_overview"');
  assert.ok(ownerCheck>=0 && action>ownerCheck);
  for(const phrase of [
    "GitHub &amp; Deployment Center","Cloudflare active version",
    "Main branch SHA","Worker traffic","Live homepage",
    "Cloudflare API version metadata does not expose a source Git SHA"
  ]) assert.ok(controls.includes(phrase),`missing deployment UI phrase: ${phrase}`);
});
