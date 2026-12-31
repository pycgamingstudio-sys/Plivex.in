import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const u='10000000-0000-4000-8000-000000000001',l='10000000-0000-4000-8000-000000000002',e='10000000-0000-4000-8000-000000000003';
await db.exec(`
create role anon;create role authenticated;create role service_role;
create table workspace_members(workspace_id text,user_id uuid,status text,role text);
insert into workspace_members values ('main','${u}','active','admin');
create table nova_wa_links(id uuid,workspace_id text,created_by uuid,state text,role_at_request text,expires_at timestamptz,deleted_at timestamptz);
insert into nova_wa_links values ('${l}','main','${u}','linked','admin',now()+interval '1 day',null);
create table nova_wa_events(id uuid,deleted_at date,replied_at date);
insert into nova_wa_events values ('${e}',null,null);
create function main_workspace_wa_identity(uuid,uuid) returns jsonb language sql as $$ select jsonb_build_object('ok',$1='${l}' and $2='${e}','actor',jsonb_build_object('workspace_id','main','user_id','${u}','role','admin')) $$;
create function main_workspace_user_can_access_scope(text,uuid,text,text) returns boolean language sql as $$ select $3='workspace' and $4='*' and current_setting('test.scope')='all' $$;set test.scope='all';
create function main_workspace_wa_entitled(text) returns boolean language sql as $$ select true $$;
create function main_workspace_user_has_permission(text,uuid,text) returns boolean language sql as $$ select $3='invoice.read' and current_setting('test.permission')='ok' $$;
set test.permission='ok';`);
await db.exec(readFileSync('supabase/migrations/20261230130000_nova_report_continuity.sql','utf8'));
const app=['main',u,null,null],wa=[null,null,l,e];
const call=async(scope,op='resume',topic=null)=>(await db.query("select nova_report_continuity($1,$2,$3,$4,$5,$6) as r",[...scope,op,topic])).rows[0].r;
for(const role of ['anon','authenticated']){
 await db.exec('set role '+role);
 await assert.rejects(call(app),/permission denied/);
 await db.exec('reset role');
}
await db.exec('set role service_role');
assert.equal(await call(app,'remember','pay'),null);
assert.equal(await call(app,'remember','due7'),'due7');
assert.equal(await call(wa),'due7');
assert.equal(await call(wa,'remember','priorities'),'priorities');
assert.equal(await call(app),'priorities');
assert.equal(await call(['other',u,null,null]),null);
assert.equal(await call(['main',e,null,null]),null);
assert.equal(await call([null,null,l,u]),null);
for(const change of ["set test.scope='branch'","set test.permission='off'","update workspace_members set role='manager'","update workspace_members set status='inactive'","update nova_wa_links set state='revoked'","update nova_wa_links set expires_at=now()","update nova_wa_links set app_report_at=now()-interval '16 minutes',wa_report_at=now()-interval '16 minutes'"]){
 await db.exec("reset role;begin;"+change+";set role service_role");
 assert.equal(await call(app),null,change);
 assert.equal(await call(wa),null,change);
 await db.exec('rollback;set role service_role');
}
assert.equal(await call(wa,'clear'),'cleared');
assert.equal(await call(app),null);
assert.equal(await call(wa),null);
console.log("Postgres continuity integration passed");
await db.exec(`reset role;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '${u}'::uuid$$;
create function auth.role() returns text language sql as $$select current_setting('role')$$;
alter table nova_wa_events add column kind text default 'accepted';
create table workspace_settings(workspace_id text,currency_code text);
insert into workspace_settings values ('main','INR'),('other','INR');
create table invoices(workspace_id text,currency text,status text,issue_date date,due_date date,is_draft boolean);`);
await db.exec(readFileSync('supabase/migrations/20261230120000_nova_due_windows.sql','utf8'));
const due=async args=>(await db.query("select nova_due_windows($1,$2,$3) as r",args)).rows[0].r;
const signed=['main',null,null],linked=[null,l,e];
await db.exec('set role authenticated');
assert.equal(await due(linked),null);
assert.equal(await due(['other',null,null]),null);
await db.exec("set test.scope='branch'");
assert.equal(await due(signed),null);
await db.exec("reset role;set test.scope='all'");
let cases=0;
for(const cc of ['INR','USD','GBP','AED','SGD','CAD','AUD']){
  await db.exec(`update workspace_settings set currency_code='${cc}' where workspace_id='main';
    truncate invoices;
    insert into invoices select 'main','${cc}',s,current_date,current_date,false from unnest(array['paid','cancelled','canceled','draft','void','written_off']) s;
    insert into invoices values ('other','${cc}','open',current_date,current_date,false),
      ('main','${cc==='GBP'?'USD':'GBP'}','open',current_date,current_date,false),
      ('main','${cc}','open',current_date+1,current_date,false),
      ('main','${cc}','open',current_date,current_date,true),
      ('main','${cc}','unpaid',current_date,null,false),
      ('main','${cc}','partially_paid',current_date,current_date,false)`);
  for(let offset=-5;offset<95;offset++){
    await db.query("update invoices set due_date=current_date+$1::integer where status='partially_paid'",[offset]);
    await db.exec("set role authenticated");
    const r=await due(signed);
    assert.deepEqual([r.currency,r.open,r.undated,r.late,r.d7,r.d30,r.d90],
      [cc,2,1,+(offset<0),...[6,29,89].map(end=>+(offset>=0&&offset<=end))]);
    await db.exec("reset role;set role service_role");
    assert.deepEqual(await due(linked),r);
    await db.exec("reset role");
    cases++;
  }
}
assert.equal(cases,700);
console.log("700 date/currency combinations matched in isolated PostgreSQL");
await db.exec(`update workspace_settings set currency_code='SGD' where workspace_id='main';alter table invoices add column total numeric;
create table stock(workspace_id text,quantity numeric,low_stock numeric);
insert into stock values ('main',2,3),('other',1,3),('main',9,5);
insert into invoices values ('main','SGD','paid',date_trunc('month',current_date)-interval '1 month',current_date,false,150),
 ('other','SGD','paid',date_trunc('month',current_date)-interval '1 month',current_date,false,900);`);
await db.exec(readFileSync('supabase/migrations/20261230140000_nova_owner_round.sql','utf8'));
const round=async args=>(await db.query("select nova_owner_round($1,$2,$3) as r",args)).rows[0].r;
await db.exec("set role authenticated");
const morning=await round(signed);
assert.equal(morning.lowStock,1);
assert.equal(morning.monthly[0].sales_minor,15000);
assert.equal(await round(linked),null);
await db.exec("reset role;set role service_role");
assert.deepEqual(await round(linked),morning);
await db.exec("reset role;update workspace_members set role='accountant';set role authenticated");
assert.equal((await round(signed)).lowStock,null);
await db.exec("set test.permission='off'");
assert.equal(await round(signed),null);
console.log("Owner brief identity, role and invoice checks passed");
// Restore the isolated database into a separate engine. Exercise both callers
// again to catch accidental reliance on the old connection or cached identity.
await db.exec(`reset role;
update workspace_members set role='admin';
insert into workspace_members values ('other','${e}','active','manager');
update workspace_settings set currency_code='SGD' where workspace_id='other';
insert into stock values ('other',1,2);
create or replace function auth.uid() returns uuid language sql as
$$select nullif(current_setting('test.actor',true),'')::uuid$$;`);
const snapshot=await db.dumpDataDir();
await db.close();
const restored=new PGlite({loadDataDir:snapshot});
try {
  const inspect=async args=>(await restored.query("select nova_owner_round($1,$2,$3) as r",args)).rows[0].r;
  const other=['other',null,null];
  await restored.exec("set test.permission='ok';set test.scope='all';set role authenticated");
  assert.equal(await inspect(signed),null);
  for(const [actor,own,foreign,stock,amount] of [[u,signed,other,1,15000],[e,other,signed,2,90000]]) {
    await restored.exec("set test.actor='"+actor+"'");
    assert.equal(await inspect(foreign),null);
    assert.equal(await inspect(linked),null);
    const view=await inspect(own);
    assert.deepEqual([view.lowStock,view.monthly[0].sales_minor],[stock,amount]);
    for (const mutation of ["status='inactive'","role='viewer'"]) {
      await restored.exec("begin;reset role;update workspace_members set "+mutation+" where user_id='"+actor+"';set role authenticated");
      assert.equal(await inspect(own),null);
      await restored.exec("rollback");
    }
  }
  await restored.exec("reset role;set role service_role");
  assert.deepEqual(await inspect(linked),morning);
  await restored.exec("reset role;update nova_wa_events set replied_at=current_date;set role service_role");
  assert.equal(await inspect(linked),null);
  console.log("Isolated restore, two active tenants, access revocation and replied event checks passed");
} finally {
  await restored.close();
}
