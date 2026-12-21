import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { registry,price,tiers,markets,meter,availability } from "../../src/lib/billing/registry.mjs";
const migration=name=>readFileSync(new URL("../migrations/20261220090"+name+".sql",import.meta.url),"utf8");
const guards=migration("300_plan_v2_guards");
test("Seven markets, 42 prices, one catalogue",()=>{
 assert.equal(Object.keys(markets).length,7);
 for(const country of Object.keys(markets)) for (const tier of tiers.slice(1,4)) {
  const m=price(country,tier,"monthly"), y=price(country,tier,"yearly");
  assert.equal(y.amountMinor,m.amountMinor*10);
  assert.equal(m.provider,country==="IN"?"cashfree":"paddle");
 }
 assert.equal(price("AE","business","yearly").amountMinor,79000);
 assert.equal(price("AE","plus","monthly").currency,"USD");
 assert.equal(price("IN","enterprise","yearly"),null);
 assert.equal(availability("payroll","GB"),"Beta");
 assert.equal(availability("payroll","IN"),"Beta");
 assert.equal(meter(30,24,true).warning,true);
 assert.equal(meter(30,30,true).remaining,3);
 assert.equal(meter(50,50,false).remaining,0);
 assert.equal(registry.minimum.eway,1);
 assert.equal(registry.minimum.einvoice,1);
 assert.equal(availability("einvoice","GB"),"Coming soon");
 assert.equal(meter(-1,37,false).remaining,Infinity);
});
test("Disposable Postgres: trial expiry, country locks, assignments, rollback, usage, grants",async()=>{
 const db=new PGlite();
 const sql=async query=>{try{return await db.exec(query)}catch(e){throw Error(e.message+" "+(e.where||"")+" "+query.slice(Math.max(0,e.position-40),Number(e.position||0)+60))}};
 const value=async query=>Object.values((await db.query("select "+query)).rows[0])[0];
 try {
 await sql(`create role anon;create role authenticated;create role service_role;create schema auth;
 create function auth.uid() returns uuid language sql as 'select null::uuid';
 create function auth.role() returns text language sql as 'select current_setting(''app.test_role'')';
 set app.test_role='service_role';
 create type public.plan_tier as enum('basic','free','pro');
 create table subscriptions(id uuid primary key default gen_random_uuid(), workspace_id text, status text,tier plan_tier,started_at timestamptz,expires_at timestamptz,provider_paused boolean,refunded_at timestamptz,plan_id text,internal_plan_key text,plan_version int default 1);
 create table workspace_documents(workspace_id text,id uuid default gen_random_uuid(),size_bytes bigint);
 create table workspace_import_batches(workspace_id text,status text,input jsonb);
 create table workspace_marketing_consents(workspace_id text,id uuid,channel text,granted boolean,deleted_at timestamptz);
 create table workspace_marketing_messages(workspace_id text,id uuid default gen_random_uuid(),status text,consent_id uuid);
 create table document_ocr_jobs(workspace_id text,id uuid default gen_random_uuid(),status text,mime_type text);
 create table profiles(id uuid,workspace_id text,created_at timestamptz);
 create table workspace_settings(workspace_id text primary key,country_code text,currency_code text);
 create table workspace_plan_catalogue(internal_plan_key text,plan_version integer,display_name text,lifecycle_status text,effective_from timestamptz,primary key(internal_plan_key,plan_version));
 create table workspace_entitlement_definitions(feature_key text primary key,description text,unit_name text,metered boolean);
 create table workspace_plan_entitlement_map(internal_plan_key text,plan_version int,feature_key text,enabled boolean);
 create table workspace_entitlement_overrides(workspace_id text,feature_key text,enabled boolean,starts_at timestamptz,expires_at timestamptz,created_at timestamptz);
 create function public.current_plan(p_workspace_id text) returns text language sql as 'select ''free''::text';
 create function public.get_access_status(p_workspace_id text) returns jsonb language sql as 'select ''{}''::jsonb';
 create function public.plan_feature_allowed(p_workspace_id text,p_feature text) returns boolean language sql as 'select false';
 create function public.main_workspace_has_entitlement(p_workspace_id text,p_feature_key text) returns boolean language sql as 'select false';
 create function public.workspace_cycle_start(text) returns date language sql as 'select current_date-1';
 create function public.enforce_plan_limit() returns trigger language plpgsql as $$
 declare v_plan text; v_ws text; v_client_id text; v_dup boolean; begin v_ws:=new.workspace_id;
  v_plan := public.current_plan(v_ws);
 return new;end $$;`);
 for (const [,table] of guards.split("for t,k,meter")[1].split("mappings loop")[0].matchAll(/\('([a-z_]+)',/g))
  await sql("create table "+table+"(id uuid default gen_random_uuid(),workspace_id text,owner_id uuid,user_id uuid,status text,role text,is_active boolean,created_at timestamptz default now());");
 await sql(migration("000_plan_v2_assignments"));
 await sql(migration("100_plan_v2_tiers"));
 await sql(migration("200_plan_v2_registry"));
 await sql(guards);
 await sql("alter table workspace_hr_employees add deleted_at timestamptz, add employment_status text default 'active';alter table invoices add is_draft boolean default false; alter table stock add quantity numeric;alter table workspace_settings add allow_negative_stock boolean default false;");
 await sql(readFileSync(new URL("../migrations/20261221170000_shared_document_usage.sql",import.meta.url),"utf8"));
 assert.deepEqual(await value("catalog from plivex_billing.release"),registry);
 await sql(`alter table subscriptions add provider text,add billing_period text,add created_at timestamptz default now();
 create schema vault;
 create table vault.decrypted_secrets(name text,decrypted_secret text);`);
 for(const file of ["202611130007_global_billing_and_cashfree_atomicity","20261122190000_paddle_billing"]) {
  const ddl=readFileSync(new URL("../migrations/"+file+".sql",import.meta.url),"utf8");
  const start=ddl.indexOf("CREATE OR REPLACE FUNCTION public.apply_");
  await sql(ddl.slice(start,ddl.indexOf("$$;",start)+3));
 }
 await sql("create table workspace_subscription_provider_events(id uuid)");
 const events=readFileSync(new URL("../migrations/20261130270000_part3_approval_entitlement_document_versioning.sql",import.meta.url),"utf8");
 const start=events.indexOf("create or replace function public.apply_paddle_subscription_webhook_event(");
 await sql(events.slice(start,events.indexOf("$function$;",start)+11));
 await sql(migration("400_plan_v2_checkout"));
 const handler=await value("prosrc from pg_proc where proname='apply_paddle_subscription_webhook_event'");
 assert.equal(handler.includes("plan_version=1"),false);
 assert.ok(handler.includes("public.apply_paddle_subscription_payment("));
 assert.equal(await value("has_function_privilege('authenticated','public.plivex_checkout_v2(text,text,text,text,boolean)','execute')"),false);
 await assert.rejects(sql("select plivex_checkout_v2('w','v2_plus_monthly','GB','paddle',true)"),/CHECKOUT_UNAVAILABLE/);
 await sql("insert into workspace_settings values('w','GB','GBP');insert into subscriptions(workspace_id,status,tier,started_at,expires_at) values('w','active','basic',now(),now()+interval '2 days')");
 const expiry=await value("expires_at::text from subscriptions");
 await sql("insert into subscriptions(workspace_id,status,tier,started_at,expires_at) values('existing','active','pro',now(),now()+interval '30 days')");
 await sql("select plivex_billing.assign_active();select plivex_billing.assign_active()");
 assert.equal(await value("count(*)::int from plivex_billing.assignments"),2);
 assert.equal(await value("target_tier from plivex_billing.assignments where workspace_id='w'"),"plus");
 assert.equal(await value("count(*)::int from subscriptions where plan_version=2"),0);
 await sql("select plivex_billing.release_plans(true);select plivex_billing.release_plans(true)");
 assert.equal(await value("public.current_plan('w')"),"plus");
 await sql("insert into stock(workspace_id,quantity) select 'w',0 from generate_series(1,37)");
 assert.equal((await value("get_access_status('w')")).limits.stock,-1);
 assert.equal((await value("get_access_status('w')")).usage.stock,37);
 await assert.rejects(sql("update stock set quantity=-1 where workspace_id='w'"),/insufficient_stock/);
 assert.equal(await value("public.plan_feature_allowed('w','einvoice')"),false);
 await sql("insert into delivery_challans(workspace_id,status) values('w','draft');update delivery_challans set status='issued' where workspace_id='w'");
 assert.equal((await value("get_access_status('w')")).usage.documents,1);
 assert.equal(await value("count(*)::int from subscriptions where plan_version=2"),2);
 assert.equal(await value("expires_at::text from subscriptions where workspace_id='w'"),expiry);
 assert.equal(await value("public.current_plan('existing')"),"pro");
 assert.equal(await value("internal_plan_key from subscriptions where workspace_id='existing'"),"pro");
 for (const [country,[currency]] of Object.entries(markets)) {
  await sql(`insert into workspace_settings values('${country}','${country}','${country==="AE"?"AED":currency}')`);
  for(const tier of tiers.slice(1,4)) for(const period of ["monthly","yearly"]) {
   const offer=price(country,tier,period);
   const key=[country,tier,period].join("_").toUpperCase();
   await sql(`truncate vault.decrypted_secrets; insert into vault.decrypted_secrets values('PLIVEX_PADDLE_PRICES_V2',jsonb_build_object('${key}','pri_'||repeat('x',26))::text)`);
   const q=await value(`plivex_checkout_v2('${country}','${offer.id}','${country}','${offer.provider}',true)`);
   assert.equal(q.amountMinor,offer.amountMinor);
   assert.equal(q.currency,currency);
   assert.equal(q.tier,tier);
  }
 }
 await assert.rejects(sql("select plivex_checkout_v2('SG','v2_business_yearly','SG','paddle',false)"),/MISSING_PADDLE_PRICE/);
 await assert.rejects(sql("select plivex_checkout_v2('SG','v2_business_yearly','GB','paddle',true)"),/BILLING_COUNTRY_MISMATCH/);
 const order="insert into subscriptions(workspace_id,status,tier,plan_version,plan_id,internal_plan_key,billing_period,provider) values('SG','created','business',2,'v2_business_yearly','business','year','paddle')";
 await sql(order);
 await assert.rejects(sql(order),/EXISTING_SUBSCRIPTION_OR_OPEN_CHECKOUT/);
 await sql("delete from subscriptions where workspace_id in ('SG','existing')");
 await sql("insert into workspace_settings values('a','GB','GBP')");
 assert.equal(await value("public.current_plan('a')"),"pro");
 assert.equal(await value("public.plan_feature_allowed('a','gstr1_export')"),false);
 await sql("update plivex_billing.trials set starts=starts-interval '15 days',ends=ends-interval '15 days'");
 assert.equal(await value("public.current_plan('a')"),"free");
 await sql("insert into invoices(workspace_id,is_draft) values('a',true)");
 assert.equal((await value("get_access_status('a')")).usage.documents,0);
 await sql("update invoices set is_draft=false where workspace_id='a'; update invoices set is_draft=true where workspace_id='a';update invoices set is_draft=false where workspace_id='a';delete from invoices where workspace_id='a'");
 assert.equal((await value("get_access_status('a')")).usage.documents,1);
 await sql("insert into invoices(workspace_id) select 'a' from generate_series(1,29);insert into quotations(workspace_id) select 'a' from generate_series(1,3)");
 await assert.rejects(sql("insert into invoices(workspace_id) values('a')"),/PLAN_LIMIT_REACHED/);
 await assert.rejects(sql("insert into workspace_hr_employees(workspace_id) values('a')"),/PLAN_FEATURE_LOCKED/);
 for(let i=0;i<2;i++) assert.equal(await value("plivex_consume_v2('a','nova',22,'test')"),22);
 await assert.rejects(sql("select plivex_consume_v2('a','nova',1,'next')"),/PLAN_LIMIT_REACHED/);
 assert.equal((await value("get_access_status('a')")).usage.documents,33);
 assert.equal(await value("has_function_privilege('authenticated','public.plivex_consume_v2(text,text,bigint,text)','execute')"),false);
 await assert.rejects(sql("select plivex_nova_intake('a',gen_random_uuid())"),/PLAN_LIMIT_REACHED/);
 await assert.rejects(sql("update workspace_settings set currency_code='USD' where workspace_id='a'"),/BILLING_MARKET_IMMUTABLE/);
 await assert.rejects(sql("insert into workspace_import_batches select 'a','preview',jsonb_agg(i) from generate_series(1,101) i"),/PLAN_LIMIT_REACHED/);
 await sql("insert into workspace_documents(workspace_id,size_bytes) values('a',500000000)");
 await assert.rejects(sql("insert into workspace_documents(workspace_id,size_bytes) values('a',1)"),/PLAN_LIMIT_REACHED/);
 await sql("insert into document_ocr_jobs(workspace_id,status,mime_type) values('a','processing','image/png');update document_ocr_jobs set status='processing'");
 assert.equal((await value("get_access_status('a')")).usage.ocr,1);
 await assert.rejects(sql("insert into workspace_marketing_messages(workspace_id,status) values('a','sending')"),/CONSENT_OR_PLAN_REQUIRED/);
 await sql(`alter table profiles add role text;
 alter table subscriptions add provider_subscription_id text,add currency text,add country_code text,add amount_minor_units bigint,
 add cancel_at_period_end boolean,add cancellation_requested_at timestamptz,add updated_at timestamptz,add plan text,add plan_name text,
 add amount_major numeric,add amount int,add amount_paise bigint,add provider_payment_id text,add payment_status text,add grace_until timestamptz,
 add provider_payment_status text,add provider_state_reconciled_at timestamptz,add user_id uuid,add user_email text,add locale_code text;
 create table payment_logs(user_id uuid,user_email text,workspace_id text,txnid text,subscription_id uuid,provider text,gateway text,currency text,
 country_code text,billing_period text,plan_id text,plan_name text,tier text,amount integer,amount_minor_units bigint,amount_major numeric,
 locale_code text,status text,outcome text,hash_verified boolean,provider_status text,gateway_status text,provider_payment_id text,raw jsonb,verified_at timestamptz,message text,source text);
 insert into profiles(id,workspace_id,role) values(gen_random_uuid(),'IN','admin');
 insert into subscriptions(workspace_id,status,tier,plan_id,plan_version,internal_plan_key,provider,started_at,expires_at,billing_period,currency,country_code,amount_minor_units)
 values('IN','active','plus','v2_plus_monthly',2,'plus','cashfree',now()-interval '29 days',now()+interval '1 day','month','INR','IN',49900);`);
 await sql(readFileSync(new URL("../migrations/20261220160000_subscription_lifecycle.sql",import.meta.url),"utf8"));
 assert.equal(await value("has_function_privilege('authenticated','public.plivex_billing_transition(uuid,text,jsonb)','execute')"),false);
 const subscription=await value("id from subscriptions where workspace_id='IN'");
 const actor=await value("id from profiles where workspace_id='IN'");
 const until=await value("expires_at::text from subscriptions where workspace_id='IN'");
 const cmd=(action,params)=>db.query("select public.plivex_billing_transition($1,$2,$3) result",[subscription,action,params]).then(r=>r.rows[0].result);
 const change={from:"v2_plus_monthly",target:"v2_pro_monthly",actor,request:crypto.randomUUID(),until,operation:"upgrade",recurring:129900,due:2667,live:false};
 await assert.rejects(cmd("reserve",{...change,actor:crypto.randomUUID()}),/STALE_SUBSCRIPTION/);
 await cmd("reserve",change);
 await assert.rejects(cmd("reserve",{...change,request:crypto.randomUUID()}),/CHANGE_PENDING/);
 const charge={...change,paid:2667,currency:"INR",receipt:"order-1"};
 await assert.rejects(cmd("upgrade",{...charge,paid:2666}),/UPGRADE_MISMATCH/);
 await cmd("upgrade",charge);
 assert.equal((await cmd("upgrade",charge)).duplicate,true);
 assert.equal(await value("current_plan('IN')"),"pro");
 assert.equal(await value("expires_at::text from subscriptions where workspace_id='IN'"),until);
 const enable={...change,operation:"enable",request:crypto.randomUUID(),from:change.target,due:0};
 await cmd("reserve",enable);
 const reference="pv_"+enable.request.replaceAll("-","");
 await cmd("enabled",{reference,request:enable.request});
 const lower={...enable,reference,request:crypto.randomUUID(),operation:"downgrade",target:change.from,recurring:49900};
 await cmd("reserve",lower);
 await cmd("schedule",lower);
 const rejectedStop={...enable,reference,operation:"stop",request:crypto.randomUUID()};
 await cmd("reserve",rejectedStop);
 await cmd("failed",rejectedStop);
 assert.equal((await cmd("read",{})).id,lower.request);
 assert.equal(await value("current_plan('IN')"),"pro");
 const renewal={...lower,paid:49900,subtotal:49900,currency:"INR",receipt:"payment-2",start:until};
 await assert.rejects(cmd("renew",{...renewal,subtotal:499}),/RECEIPT_MISMATCH/);
 await cmd("renew",renewal);
 assert.equal((await cmd("renew",renewal)).duplicate,true);
 assert.equal(await value("tier::text from subscriptions where workspace_id='IN'"),"plus");
 assert.equal(await value("count(*)::int from payment_logs"),2);
 await assert.rejects(cmd("renew",{...renewal,receipt:"another"}),/WRONG_PERIOD/);
 assert.equal(await value("current_plan('IN')"),"pro");
 await sql("update plivex_billing.prepaid_access set ends_at=now()-interval '1 second';update subscriptions set started_at=now()-interval '1 second' where workspace_id='IN'");
 assert.equal(await value("current_plan('IN')"),"plus");
 await sql("delete from plivex_billing.prepaid_access;delete from plivex_billing.settlements; delete from plivex_billing.changes; delete from subscriptions where workspace_id='IN'");
 await sql(`insert into profiles(id,workspace_id,role) values(gen_random_uuid(),'GB','admin');
 insert into vault.decrypted_secrets values('PLIVEX_PADDLE_PRICES_V2_SANDBOX',jsonb_build_object('GB_BUSINESS_MONTHLY','pri_'||repeat('a',26))::text);
 insert into subscriptions(workspace_id,status,tier,plan_id,plan_version,internal_plan_key,provider,started_at,expires_at,billing_period,currency,country_code,amount_minor_units,provider_subscription_id)
 values('GB','active','pro','v2_pro_monthly',2,'pro','paddle',now()-interval '12 days',now()+interval '17 days','month','GBP','GB',2900,'provider-test');`);
 const gb=await value("id from subscriptions where workspace_id='GB'");
 const rpc=(action,params)=>db.query("select public.plivex_billing_transition($1,$2,$3) result",[gb,action,params]).then(r=>r.rows[0].result);
 const preview={from:"v2_pro_monthly",target:"v2_business_monthly",reference:"provider-test",actor:await value("id from profiles where workspace_id='GB'"),
 request:crypto.randomUUID(),until:await value("expires_at::text from subscriptions where workspace_id='GB'"),operation:"upgrade",recurring:6500,due:2040,live:false};
 await rpc("reserve",preview);
 const invoice={...preview,currency:"GBP",paid:2040,receipt:"paddle-upgrade",price:"pri_"+"a".repeat(26)};
 await assert.rejects(rpc("upgrade",{...invoice,price:"pri_"+"b".repeat(26)}),/RECEIPT_MISMATCH/);
 await assert.rejects(rpc("upgrade",{...invoice,reference:"other"}),/PAYMENT_MISMATCH/);
 await assert.rejects(rpc("upgrade",{...invoice,paid:2041}),/UPGRADE_MISMATCH/);
 await rpc("upgrade",invoice);
 assert.equal(await value("current_plan('GB')"),"business");
 assert.equal(await value("expires_at::text from subscriptions where workspace_id='GB'"),preview.until);
 const stop={...preview,from:preview.target,due:0,operation:"stop",request:crypto.randomUUID()};
 await rpc("reserve",stop);
 await rpc("stopped",stop);
 assert.equal(await value("current_plan('GB')"),"business");
 await assert.rejects(rpc("renew",{...invoice,receipt:"unwanted-renewal"}),/RENEWAL_BLOCKED/);
 await sql("delete from plivex_billing.settlements;delete from plivex_billing.changes;delete from subscriptions where workspace_id='GB'");
 await sql("set app.test_role='authenticated'");
 await assert.rejects(sql("select get_access_status('w')"),/WORKSPACE_ACCESS_DENIED/);
 await sql("select plivex_billing.release_plans(false);select plivex_billing.release_plans(false)");
 assert.equal(await value("plan_version from subscriptions"),1);
 assert.equal(await value("expires_at::text from subscriptions"),expiry);
 } finally {await db.close()}
});

import {prorate,requestId,reference,mandatePlan,paddleDue,paddleChange} from "../functions/_shared/lifecycle.mjs";
test("Proration uses exact minor units and no new billing period",()=>{
 assert.equal(prorate(49900,129900,0,30,15),40000);
 assert.equal(prorate(49900,129900,0,30,29),2667);
 assert.equal(prorate(499000,2999000,0,366*86400000,183*86400000),1250000);
 assert.throws(()=>prorate(49900,129900,0,30,30));
 assert.throws(()=>prorate(129900,49900,0,30,12));
});
test("Provider change modes, mandate cap and event correlation",()=>{
 const p="pri_"+"x".repeat(26);
 assert.equal(paddleChange(p,"upgrade").proration_billing_mode,"prorated_immediately");
 assert.equal(paddleChange(p,"downgrade").proration_billing_mode,"do_not_bill");
 assert.equal(paddleDue({immediate_transaction:{currency_code:"GBP",details:{totals:{grand_total:"1310"}}}},"GBP"),1310);
 assert.throws(()=>paddleDue({},"GBP"));
 const id=crypto.randomUUID();
 assert.equal(requestId(reference(id)),id);
 assert.equal(requestId("invalid"),null);
 assert.equal(mandatePlan({...price("IN","pro","yearly"),name:"Pro"}).plan_recurring_amount,12990);
 assert.throws(()=>mandatePlan(price("US","plus","monthly")));
});
