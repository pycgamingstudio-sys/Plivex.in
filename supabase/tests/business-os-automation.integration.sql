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

do $$
<<business_os_automation>>
declare rule_id uuid:=gen_random_uuid(); event_id uuid; w text:='qa-contracts'; owner_id uuid:='eeeeeeee-0000-4000-8000-000000000001'; record_id uuid:=gen_random_uuid();
begin
 insert into public.workspace_automation_rules(id,workspace_id,name,event_type,action_config,created_by)
 values(rule_id,w,'Review payroll posting','business.payroll_finalized','{"title":"Review Books entry"}',owner_id);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(w,owner_id,'hr.finalize','hr_command',record_id::text,'{"sensitive":"avoid broadcasting salaries"}');
 select id into strict event_id from public.workspace_event_outbox where workspace_id=w and event_type='business.payroll_finalized' and entity_id=record_id::text and not (payload?'sensitive');
 perform public.process_main_workspace_automation_events(50);
 perform public.process_main_workspace_automation_events(50);
 if (select count(*) from public.workspace_automation_tasks where source_event_id=event_id and workspace_automation_tasks.rule_id=business_os_automation.rule_id)<>1 then raise exception 'business event did not produce exactly one task';end if;
end; $$;
rollback;
