import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

test("Monthly payroll enforces workspace, country, calculations, review and replay protection",async()=>{
 const db=new PGlite();
 try {
 await db.exec(`create schema auth; create schema business_access; create role anon;create role authenticated;
 create type public.app_role as enum ('accountant','admin');
 create function auth.uid() returns uuid language sql as 'select current_setting(''test.actor'')::uuid';
 create function business_access.hr_permission(text,text) returns boolean language sql as 'select true';
 create function public.has_ws_role(text,public.app_role[]) returns boolean language sql as 'select current_setting(''test.reviewer'')::boolean';
 create function public.plivex_plans_v2_enabled() returns boolean language sql as 'select true';
 create function public.plan_feature_allowed(text,text) returns boolean language sql as 'select current_setting(''test.plan'')::boolean';
 create table public.profiles(id uuid,workspace_id text);
 create table public.workspace_members(workspace_id text,user_id uuid,status text);
 create table public.workspace_audit_events(workspace_id text,actor_id uuid,action text,entity_type text,entity_id text,correlation_id uuid,metadata jsonb);
 create table public.workspace_settings(workspace_id text,country_code text,currency_code text,business_os_hr_enabled boolean);
 create table public.workspace_hr_employees(workspace_id text,id uuid,name text,country_code text,employment_type text,employment_status text,deleted_at timestamptz,hire_date date,termination_date date,primary key(workspace_id,id));
 create table public.workspace_hr_payroll_runs(id uuid,workspace_id text,country_code text,period date,expense_account uuid,wages_account uuid,statutory_account uuid,created_by uuid,status text default 'draft',updated_at timestamptz,deleted_at timestamptz,primary key(workspace_id,id));
 create table public.workspace_hr_payslips(workspace_id text,country_code text,employee_id uuid,run_id uuid,gross numeric,deductions numeric,employer_cost numeric,net numeric,breakdown jsonb,created_by uuid,unique(workspace_id,employee_id,run_id));
 set test.plan='true';set test.reviewer='false';`);
 await db.exec(readFileSync(new URL("../migrations/20261221171000_reviewed_payroll.sql",import.meta.url),"utf8"));
 const author=crypto.randomUUID(),reviewer=crypto.randomUUID();
 const pay=async(w,op,args={})=>(await db.query("select workspace_monthly_pay($1,$2,$3) result",[w,op,JSON.stringify(args)])).rows[0].result;
 for(const [country,currency] of Object.entries({US:"USD",GB:"GBP",AU:"AUD",CA:"CAD",SG:"SGD"})){
 const run=crypto.randomUUID(),employee=crypto.randomUUID();
 await db.exec(`set test.actor='${author}';insert into workspace_settings values('${country}','${country}','${currency}',true);
 insert into profiles values('${author}','${country}'),('${reviewer}','${country}');
 insert into workspace_members values('${country}','${author}','active'),('${country}','${reviewer}','active');
 insert into workspace_hr_employees values('${country}','${employee}','Test','${country}','employee','active');`);
 const spec=await pay(country,"list");
 assert.equal(spec.currency,currency);
 const details={gross:"1000.50",country,currency,basis:"Reviewed pay reference"};
 for(const side of ["employee","employer"])details[side]=Object.fromEntries(spec[side].map(name=>[name,{base:0,percent:0,amount:0}]));
 details.employee[spec.employee[0]]={base:"1000.50",percent:"1",amount:"0"};
 details.employer[spec.employer[0]].amount="12.50";
 await pay(country,"create",{run,period:"2026-11-01",expense_account:crypto.randomUUID(),wages_account:crypto.randomUUID(),statutory_account:crypto.randomUUID()});
 await assert.rejects(pay(country,"save",{run,employee,details:{...details,country:'IN'}}),/INVALID_PAY/);
 const {totals}=await pay(country,"save",{run,employee,details});
 assert.equal(totals.net,990.49);assert.equal(totals.employer,12.5);
 await assert.rejects(pay(country,"calculate",{run}),/ACCOUNTANT/);
 const revision=(await pay(country,"list")).drafts[0].revision;
 await db.exec("set test.reviewer='true'");
 await assert.rejects(pay(country,"verify",{run,employee,revision}),/UNAUTHORIZED/);
 await db.exec(`set test.actor='${reviewer}'`);
 await pay(country,"verify",{run,employee,revision});
 await db.exec(`set test.actor='${author}';set test.reviewer='false'`);
 assert.equal((await pay(country,"calculate",{run})).count,1);
 await assert.rejects(pay(country,"calculate",{run}),/DRAFT_REQUIRED/);
 }
 assert.equal((await db.query("select count(*)::int n from workspace_hr_payslips")).rows[0].n,5);
 await assert.rejects(pay("wrong","list"),/WORKSPACE_ACCESS_DENIED/);
 await db.exec("set test.plan='false'");
 await assert.rejects(pay("SG","list"),/LOCKED/);
 await db.exec(`create schema plivex_billing;
 create table plivex_billing.events(workspace_id text,kind text,detail jsonb,actor uuid);
 alter table profiles add role text default 'admin';
 alter table workspace_members add role text default 'admin';`);
 await db.exec(readFileSync(new URL("../migrations/20261221172000_payroll_demo.sql",import.meta.url),"utf8"));
 const demo=async(w,op,inputs={})=>(await db.query("select workspace_payroll_demo($1,$2,$3) result",[w,op,JSON.stringify(inputs)])).rows[0].result;
 await assert.rejects(demo("wrong","activate"),/WORKSPACE_ADMIN_REQUIRED/);
 await assert.rejects(demo("US","preview"),/DEMO_INACTIVE/);
 for(const [country,currency] of Object.entries({IN:"INR",AE:"AED",US:"USD",GB:"GBP",AU:"AUD",CA:"CAD",SG:"SGD"})){
   if(["IN","AE"].includes(country)){
     await db.exec(`insert into workspace_settings values('${country}','${country}','${currency}',false);
     insert into profiles(id,workspace_id) values('${author}','${country}');
     insert into workspace_members(workspace_id,user_id,status) values('${country}','${author}','active');`);
   }
   assert.equal((await demo(country,"status")).state,"eligible");
   const active=await demo(country,"activate");
   assert.equal(active.country,country);
   assert.equal(active.expiresAt,(await demo(country,"activate")).expiresAt);
   const inputs={currency,gross:1000};
   for(const side of ["employee","employer"])inputs[side]=Object.fromEntries(active[side].map(k=>[k,{amount:0,percent:0,base:0}]));
   inputs.employee[active.employee[0]].amount=150;
   assert.equal((await demo(country,"preview",inputs)).totals.net,850);
   await assert.rejects(pay(country,"list"),/LOCKED|MARKET_MISMATCH|no rows/);
 }
 assert.equal((await db.query("select count(*)::int n from plivex_billing.events")).rows[0].n,7);
 assert.equal((await db.query("select count(*)::int n from workspace_hr_payslips")).rows[0].n,5);
 await db.exec("update plivex_billing.payroll_demo set starts_at=starts_at-interval '11 days',ends_at=ends_at-interval '11 days'");
 assert.equal((await demo("US","activate")).state,"expired");
 await assert.rejects(demo("US","preview"),/DEMO_INACTIVE/);
 }finally{await db.close()}
});
