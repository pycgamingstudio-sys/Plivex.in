// PostgreSQL integration for report continuity and approval replay.
// Auth, entitlements and final approval issuer are test doubles. No outbound I/O.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';

export async function databaseCases(check,uuid){
  const db=new PGlite();
  const actor=uuid(8001),workspace=uuid(8002);
  const migration=name=>db.exec(readFileSync('supabase/migrations/'+name+'.sql','utf8'));
  try{
    await db.exec(`
      create role anon;create role service_role;create role authenticated;
      create schema global;create schema auth;
      create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
      create table global.workspace_members(user_id uuid,workspace_id uuid,status text);
      insert into global.workspace_members values ('${actor}','${workspace}','active');
      create table assistant_action_batches(id serial primary key,workspace_id text,user_id uuid,idempotency_key text,
        request_hash text,status text default 'pending',result jsonb,completed_at timestamptz,unique(workspace_id,idempotency_key));
      create table issued(request text);
      create function global_approval_decide_v2(uuid,uuid,jsonb) returns jsonb language sql as $$
        insert into issued values ($3->>'requestId');
        select jsonb_build_object('ok',true,'requestId',$3->>'requestId')
      $$;
      create table workspace_members(workspace_id text,user_id uuid,status text,role text);
      create table nova_wa_links(id uuid,workspace_id text,created_by uuid,state text,role_at_request text,expires_at timestamptz,deleted_at timestamptz);
      create table nova_wa_events(id uuid,deleted_at date,replied_at date);
      create function main_workspace_wa_identity(uuid,uuid) returns jsonb language sql as $$
        select jsonb_build_object('ok',true,'actor',jsonb_build_object('workspace_id',workspace_id,'user_id',created_by))
        from nova_wa_links where id=$1 and id=$2
      $$;
      create function main_workspace_user_can_access_scope(text,uuid,text,text) returns boolean language sql as $$select $3='workspace' and $4='*'$$;
      create function main_workspace_wa_entitled(text) returns boolean language sql as $$select true$$;
      create function main_workspace_user_has_permission(text,uuid,text) returns boolean language sql as $$select $3='invoice.read'$$;
    `);
    await migration('20261128124500_assistant_global_approval_decision_idempotency');
    await migration('20261230130000_nova_report_continuity');
    const scalar=async(sql,params)=>(await db.query(sql,params)).rows[0].r;
    const approve=(key,requestId)=>scalar('select assistant_decide_global_approval_idempotent($1,$2,$3,$4,$5) r',
      [actor,workspace,key,'test-request-'+requestId,JSON.stringify({requestId})]);
    await db.exec('set role authenticated');
    for(let n=1;n<=500;n++){
      const key=uuid(1000+n),request=uuid(2000+n);
      const original=await approve(key,request);
      const replay=await approve(key,request);
      check('execution',{key,request,taps:2},[true,false,true,request],[original.ok,original.duplicate,replay.duplicate,replay.requestId]);
    }
    await db.exec('reset role');
    if(await scalar('select count(*)::int r from issued')!==500 ||
       await scalar('select count(distinct request)::int r from issued')!==500)throw Error('Duplicate or missing decisions');

    const report=(n,app,op,topic=null)=>scalar('select nova_report_continuity($1,$2,$3,$4,$5,$6) r',
      [...(app?['tenant'+n,actor,null,null]:[null,null,uuid(n),uuid(n)]),op,topic]);
    await db.exec(`insert into workspace_members select 'tenant'||i,'${actor}','active','manager' from generate_series(1,500) i;
      insert into nova_wa_links select ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'tenant'||i,
      '${actor}','linked','manager',now()+interval '1 day',null from generate_series(1,500) i;
      insert into nova_wa_events select id,null,null from nova_wa_links;
      set role service_role`);
    for(let n=1;n<=500;n++){
      const topic=['due','due7','due30','due90','round','priorities'][n%6];
      const app=n%4<2;
      const saved=await report(n,app,'remember',topic);
      if(saved!==topic)throw Error('Memory fixture failed '+n);
    }
    await db.exec(`reset role;update nova_wa_links set
      app_report_at=app_report_at-(substring(workspace_id,7)::int%30)*interval '1 minute',
      wa_report_at=wa_report_at-(substring(workspace_id,7)::int%30)*interval '1 minute';
      set role service_role`);
    for(let n=1;n<=500;n++){
      const topic=['due','due7','due30','due90','round','priorities'][n%6];
      const app=n%4<2,age=n%30;
      const answer=await report(n,!app,'resume');
      const sameSide=await report(n,app,'resume');
      check('memory',{n,topic,app,age},[age<15?topic:null,null],[answer,sameSide]);
    }
    await db.exec(`reset role;
      update nova_wa_links set app_report_at=now(),wa_report_at=now();
      update workspace_members set status='inactive' where substring(workspace_id,7)::int%4=0;
      update workspace_members set role='accountant' where substring(workspace_id,7)::int%4=1;
      update nova_wa_links set state='revoked' where substring(workspace_id,7)::int%4=2;
      update nova_wa_links set expires_at=now() where substring(workspace_id,7)::int%4=3;
      set role service_role`);
    for(let n=1;n<=500;n++){
      const revoke=['inactive','role changed','unlinked','expired'][n%4];
      check('security',{n,revoke},[null,null,null],[await report(n,true,'resume'),await report(n,false,'resume'),await report(n,true,'remember','round')]);
    }
  }finally{await db.close();}
}
