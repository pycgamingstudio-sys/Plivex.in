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
declare w text:='qa-contracts'; k uuid:=gen_random_uuid(); result jsonb;
begin
 result:=public.main_workspace_import(w,'preview',k,'salesforce.csv','clients','[{"name":"Sample Import","email":"import@example.test"}]');
 if result->>'count' is distinct from '1' or exists(select 1 from public.clients where workspace_id=w and email='import@example.test') then raise exception 'dry run wrote a record';end if;
 perform public.main_workspace_import(w,'apply',k);
 perform public.main_workspace_import(w,'apply',k);
 if (select count(*) from public.clients where workspace_id=w and email='import@example.test')<>1 then raise exception 'retry did not retain one row';end if;
 begin
  perform public.main_workspace_import(w,'preview',gen_random_uuid(),'duplicate.csv','clients','[{"name":"New","email":"import@example.test"}]');
  raise exception 'duplicate accepted';
 exception when raise_exception then if sqlerrm not like 'duplicate_row:%' then raise;end if;end;
 perform public.main_workspace_import(w,'request_rollback',k);
 perform set_config('test.import_batch',k::text,true);
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.workspace_import_batches where id=k) then raise exception 'batch visible across workspaces';end if;
end; $$;
reset role;
do $$
declare approval uuid;
begin
 select approval_id into strict approval from public.workspace_import_batches where id=current_setting('test.import_batch')::uuid;
 if public.main_workspace_decide_approval_v2('qa-contracts','eeeeeeee-0000-4000-8000-000000000002',approval,'approve','Verified import reversal')->>'ok' is distinct from 'true' then raise exception 'rollback approval failed';end if;
end; $$;
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$ begin
 perform public.main_workspace_import('qa-contracts','rollback',current_setting('test.import_batch')::uuid);
 perform public.main_workspace_import('qa-contracts','rollback',current_setting('test.import_batch')::uuid);
 if exists(select 1 from public.clients where workspace_id='qa-contracts' and email='import@example.test') then raise exception 'rollback retained the imported row';end if;
end; $$;
rollback;
