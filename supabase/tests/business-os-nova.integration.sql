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

update auth.users set phone='15550001234',phone_confirmed_at=now() where id='eeeeeeee-0000-4000-8000-000000000001';
update public.workspace_settings set nova_daily_token_budget=1000 where workspace_id='qa-contracts';
do $$
declare w text:='qa-contracts'; actor uuid:='eeeeeeee-0000-4000-8000-000000000001';
begin
 if not public.main_workspace_nova_reserve(w,actor,700) or public.main_workspace_nova_reserve(w,actor,301) then raise exception 'budget did not cap reservations';end if;
 if not public.main_workspace_nova_reserve(w,actor,300) then raise exception 'exact final reservation rejected';end if;
 if public.main_workspace_nova_whatsapp_tasks(w,'15550001234','msg-1234') is distinct from 0 then raise exception 'confirmed sender not recognized';end if;
 if public.main_workspace_nova_whatsapp_tasks(w,'15550001234','msg-1234') is not null then raise exception 'message replay accepted';end if;
 if public.main_workspace_nova_whatsapp_tasks('qa-contract-other','15550001234','msg-5678') is not null then raise exception 'sender escaped tenant';end if;
 if has_function_privilege('authenticated','public.main_workspace_nova_reserve(text,uuid,int)','execute') or has_function_privilege('anon','public.main_workspace_nova_whatsapp_tasks(text,text,text)','execute') then raise exception 'browser can impersonate service';end if;
end; $$;
rollback;
