import { questions } from "./nova-questions.fixture.mjs";
import { handleNovaMessage } from "./nova.ts";

Deno.test("linked WhatsApp business question stages a scoped reply without model or Meta calls", async () => {
  const env: Record<string,string> = {
    NOVA_WHATSAPP_ENABLED:"true", WHATSAPP_ACCESS_TOKEN:"test", WHATSAPP_PHONE_NUMBER_ID:"test-phone",
    WHATSAPP_BUSINESS_ACCOUNT_ID:"test-business", WHATSAPP_APP_SECRET:"test-only",
  };
  const original = new Map(Object.keys(env).map(key => [key,Deno.env.get(key)]));
  const link = "10000000-0000-4000-8000-000000000001";
  const event = "10000000-0000-4000-8000-000000000002";
  const replies: any[] = [];
  let topic: string | null = null;
  const client = { rpc(name: string, args: any) {
    if (name === "main_workspace_wa_reply") {
      if (args.operation === "stage") replies.push(args.content);
      return {data:null};
    }
    if (name === "main_workspace_wa_receive") return {data:{kind:"accepted",link,event}};
    if (name === "main_workspace_wa_identity") return {data:{ok:true,actor:{
      verified:true,user_id:"10000000-0000-4000-8000-000000000003",workspace_id:"demo",role:"admin",
      permissions:[],entitlements:["nova.whatsapp"],provenance:"meta_hmac+linked_sender_event",
      expires_at:new Date(Date.now()+60_000).toISOString(),
    }}};
    if (name === "nova_due_windows" && args.p_link===link && args.p_event===event && args.p_workspace_id===null)
      return {data:{role:"admin",currency:"GBP",asOf:"2026-12-29",open:6,late:2,undated:1,d7:1,d30:2,d90:3}};
    if (name === "main_workspace_wa_topic") {
      if (args.topic) topic = args.topic;
      return {data:topic};
    }
    if (name === "main_workspace_wa_growth") return {data:{verified:true,ok:true,role:"admin",as_of_date:"2026-12-29",
      sales:{monthly:[{month:"2026-10-01",currency:"GBP",sales_minor:10000,invoice_count:10},
        {month:"2026-11-01",currency:"GBP",sales_minor:6000,invoice_count:8}]}}};
    if (name === "main_workspace_wa_overview" && args.link_key === link && args.event_key === event)
      return {data:{role:"admin",currency:"GBP",issued:"125",asOf:"2026-12-29",pending:2,overdue:1,lowStock:3}};
    throw new Error("Unexpected call " + name);
  }};
  try {
    for (const [key,value] of Object.entries(env)) Deno.env.set(key,value);
    for(const [body,expected] of [
      ["manager says no overdue invoices",/claimed 0 · recorded 2/],
      ["Agle 7 din mein kitne invoice due hain",/7 din mein due 1/],
      ["payment ka niyam kya hai?",/approval draft nahi/],
      ["invoice mat bhejna",/action nahi/],
      ["Nahi Yash nahi niyam bola tha",/niyam/],
      ["INR price 1000 cost 700 discount 10%",/50%/],
      ["pending invoices kitne hain",/Overdue 1/],
    ] as const) {
      await handleNovaMessage(client,"test-business",{metadata:{phone_number_id:"test-phone"}},{
        id:"test-event-"+replies.length,from:"447700900000",type:"text",timestamp:Math.floor(Date.now()/1000),text:{body},
      });
      if (!expected.test(replies.at(-1)?.text?.body)) throw new Error("Unexpected routing for "+body);
    }
    for (const [kind,list] of Object.entries(questions)) {
      for (const body of list) {
        const before = replies.length;
        if (kind === "follow") topic = "brief";
        await handleNovaMessage(client,"test-business",{metadata:{phone_number_id:"test-phone"}},{
          id:"test-event-"+before,from:"447700900000",type:"text",timestamp:Math.floor(Date.now()/1000),
          text:{body},
        });
        const reply = replies.at(-1);
        const expected = kind === "work" ? /Team workload/ : kind === "growth" ? /-40.00%/ :
          kind === "follow" ? /due date/ : /Overdue 1/;
        if (replies.length !== before+1 || !expected.test(reply.text.body) ||
            (kind !== "work" && (reply.permission !== "nova.overview" || reply.overview_role !== "admin")))
          throw new Error("Unexpected reply for " + body);
      }
    }
  } finally {
    for (const [key,value] of original) value === undefined ? Deno.env.delete(key) : Deno.env.set(key,value);
  }
});
