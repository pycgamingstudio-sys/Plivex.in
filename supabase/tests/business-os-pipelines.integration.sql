\set ON_ERROR_STOP on
begin;

set local session_replication_role=replica;
insert into auth.users(id,email) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000002','business-task-staff@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test')
on conflict(id) do nothing;
set local session_replication_role=origin;
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,role,workspace_id,email,full_name) values
 ('eeeeeeee-0000-4000-8000-000000000001','admin','qa-contracts','business-task-owner@example.test','Task owner'),
 ('eeeeeeee-0000-4000-8000-000000000002','admin','qa-contracts','business-task-staff@example.test','Task staff'),
 ('eeeeeeee-0000-4000-8000-000000000003','admin','qa-contract-other','business-task-outsider@example.test','Outside owner');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by) values
 ('qa-contracts','IN','en-IN','INR','eeeeeeee-0000-4000-8000-000000000001'),
 ('qa-contract-other','SG','en-SG','SGD','eeeeeeee-0000-4000-8000-000000000003');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test','qa-contracts','pro','pro','active',now()-interval '1 day',now()+interval '1 year'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test','qa-contract-other','pro','pro','active',now()-interval '1 day',now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 select workspace_id||id::text,workspace_id,id,case when workspace_id='qa-contracts'
   then 'eeeeeeee-0000-4000-8000-000000000001'::uuid else id end,email,full_name,role,'active'
 from public.profiles where workspace_id in ('qa-contracts','qa-contract-other') on conflict do nothing;

select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare
 pipe uuid:=gen_random_uuid(); first_lead uuid:=gen_random_uuid(); second_lead uuid:=gen_random_uuid(); cap uuid; evt uuid:=gen_random_uuid(); report jsonb;
 pool uuid[]:=array['eeeeeeee-0000-4000-8000-000000000001'::uuid,'eeeeeeee-0000-4000-8000-000000000002'::uuid];
 stages jsonb:='[{"name":"New","kind":"open","probability":10},{"name":"Review","kind":"open","probability":50,"required_fields":["email"]},{"name":"Lost","kind":"lost","probability":0}]';
begin
 perform public.main_workspace_configure_pipeline('qa-contracts',pipe,'Retail',stages,'{"value":40,"email":20}',pool,true);
 insert into public.leads(id,workspace_id,name,value,email,currency_code) values(first_lead,'qa-contracts','First',200,'first@example.test','INR'),(second_lead,'qa-contracts','Second',400,null,'INR');
 perform public.main_workspace_save_deal('qa-contracts',pipe,first_lead,'Review',null,current_date-1,null,null,true,evt);
 perform public.main_workspace_save_deal('qa-contracts',pipe,first_lead,'Review',null,current_date-1,null,null,true,evt);
 begin
  perform public.main_workspace_save_deal('qa-contracts',pipe,second_lead,'Review',null,current_date,null,null,true);
  raise exception 'server-side stage gate was not enforced';
 exception when others then
  if sqlerrm not like '%stage_gate_required_fields_missing%' then raise; end if;
 end;
 perform public.main_workspace_save_deal('qa-contracts',pipe,second_lead,'New',null,current_date,null,null,true);
 if (select owner_id from public.leads where id=first_lead) is distinct from pool[1] or (select owner_id from public.leads where id=second_lead) is distinct from pool[2] then raise exception 'rotation failed'; end if;
 report:=public.main_workspace_pipeline_report('qa-contracts',pipe);
 if (report#>>'{currencies,0,weighted}')::numeric<>140 or (report#>>'{deals,0,score}')::int<>60 then raise exception 'wrong forecast or score: %',report; end if;
 if report#>>'{deals,0,risk}' is distinct from 'overdue'
   or not exists(select 1 from public.workspace_sales_deal_stage_history where workspace_id='qa-contracts' and pipeline_id=pipe and to_stage='Review') then
  raise exception 'server-side risk flag or stage history missing: %',report;
 end if;
 perform public.main_workspace_save_deal('qa-contracts',pipe,second_lead,'Lost',90,null,'Price',null,false);
 if public.main_workspace_pipeline_report('qa-contracts',pipe)#>>'{losses,0,lost_reason}' is distinct from 'Price' then raise exception 'lost reason missing'; end if;
 if not exists(select 1 from public.main_workspace_pipeline_funnel('qa-contracts',pipe) where stage='Lost' and entered=1 and total=2) then raise exception 'incorrect funnel'; end if;
 select capture_key into strict cap from public.workspace_sales_pipelines where id=pipe;
 perform set_config('test.pipeline_capture_key',cap::text,true);
 if has_function_privilege('authenticated','public.main_workspace_capture_lead(uuid,uuid,text,text,text)','execute')
 or has_function_privilege('anon','public.main_workspace_capture_lead(uuid,uuid,text,text,text)','execute') then raise exception 'intake RPC exposed'; end if;
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.workspace_sales_deals where pipeline_id=pipe) then raise exception 'deals leaked'; end if;
 begin
  perform public.main_workspace_pipeline_report('qa-contracts',pipe);
  raise exception 'report leaked';
 exception when insufficient_privilege then null;
 end;
end;
$$;
reset role;
-- Mirror the service client used by workspace-platform. Its JWT has no end-user subject.
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare cap uuid:=current_setting('test.pipeline_capture_key')::uuid; evt uuid:=gen_random_uuid();
begin
 if not public.main_workspace_capture_lead(cap,evt,'Fixture Visitor','visitor@example.test',null) then raise exception 'initial capture failed'; end if;
 if not public.main_workspace_capture_lead(cap,evt,'Fixture Visitor','visitor@example.test',null) then raise exception 'capture retry failed'; end if;
end;
$$;
reset role;
do $$ begin
 if (select count(*) from public.workspace_sales_intake where workspace_id='qa-contracts')<>1 then raise exception 'duplicate intake'; end if;
end; $$;
rollback;
