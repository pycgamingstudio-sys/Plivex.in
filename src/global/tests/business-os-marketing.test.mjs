import test from "node:test";
import assert from "node:assert/strict";
import {marketingIntent,marketingReply} from "../../../supabase/functions/_shared/assistant-marketing-tools.mjs";
test("Nova can draft a campaign but cannot request a send",()=>{
 const id="eeeeeeee-0000-4000-8000-000000000001";
 assert.deepEqual(marketingIntent("Draft campaign "+id),{tool:"draft_campaign",id});
 assert.equal(marketingIntent("Send campaign "+id),null);
});
test("Nova suggests only workspace audiences",async()=>{
 const query={select(){return this;},eq(k,v){assert.equal(k,"workspace_id");assert.equal(v,"workspace-A");return this;},order(){return this;},limit(){return {data:[{name:"Repeat buyers"}]};}};
 assert.match(await marketingReply({from:()=>query},"workspace-A",{tool:"suggest_segment"}),/Repeat buyers/);
});

test("campaign workspace data fails closed instead of presenting partial records as an empty audience", async () => {
 const panel = await (await import("node:fs/promises")).readFile(new URL("../../components/workspace/WorkspaceCampaigns.jsx", import.meta.url), "utf8");
 assert.match(panel, /rows\.some\(r=>r\.error\)\)\{setData\(null\);setError\(/);
 assert.match(panel, /No partial audience or campaign list is being shown/);
 assert.match(panel, /marketing\.readiness/);
 assert.match(panel, /marketing\.dispatch/);
});
