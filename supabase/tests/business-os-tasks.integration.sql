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
 ('eeeeeeee-0000-4000-8000-000000000001','admin','qa-business-task','business-task-owner@example.test','Task owner'),
 ('eeeeeeee-0000-4000-8000-000000000002','employee','qa-business-task','business-task-staff@example.test','Task staff'),
 ('eeeeeeee-0000-4000-8000-000000000003','admin','qa-business-other','business-task-outsider@example.test','Outside owner');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by) values
 ('qa-business-task','IN','en-IN','INR','eeeeeeee-0000-4000-8000-000000000001'),
 ('qa-business-other','SG','en-SG','SGD','eeeeeeee-0000-4000-8000-000000000003');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test','qa-business-task','pro','pro','active',now()-interval '1 day',now()+interval '1 year'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test','qa-business-other','pro','pro','active',now()-interval '1 day',now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 select workspace_id||id::text,workspace_id,id,case when workspace_id='qa-business-task'
   then 'eeeeeeee-0000-4000-8000-000000000001'::uuid else id end,email,full_name,role,'active'
 from public.profiles where workspace_id in ('qa-business-task','qa-business-other') on conflict do nothing;

select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare
  v_work constant text:='qa-business-task';
  v_key constant uuid:='eeeeeeee-0000-4000-8000-100000000001';
  v_project constant uuid:='eeeeeeee-0000-4000-8000-200000000001';
  v_staff constant uuid:='eeeeeeee-0000-4000-8000-000000000002';
  v_values jsonb:=jsonb_build_object('title','Call customer','assignee',v_staff,'project_id',v_project);
  v_task uuid;
  v_result jsonb;
begin
  if public.main_workspace_task_command(v_work,'create_project','{"name":"Customer onboarding"}',v_project)->>'ok'<>'true' then
    raise exception 'Manager could not create project';
  end if;
  v_result:=public.main_workspace_task_command(v_work,'create_task',v_values,v_key);
  if v_result->>'ok' is distinct from 'true' then raise exception 'Creation failed: %',v_result; end if;
  v_task:=(v_result->>'id')::uuid;
  if public.main_workspace_task_command(v_work,'create_task',v_values,v_key)->>'id' is distinct from v_task::text
    or public.main_workspace_task_command(v_work,'create_task',v_values||'{"title":"Different"}',v_key)->>'ok' is distinct from 'false' then
    raise exception 'Task idempotency failed';
  end if;
  if public.main_workspace_task_command(v_work,'create_task','{"title":"Private owner task"}',gen_random_uuid())->>'ok' is distinct from 'true' then
    raise exception 'Personal task could not be saved';
  end if;
  perform set_config('request.jwt.claim.sub',v_staff::text,true);
  if (select count(id) from public.workspace_tasks where workspace_id=v_work)<>1 then
    raise exception 'Staff sees a private task or cannot see the assigned task';
  end if;
  if public.main_workspace_task_command(v_work,'create_project','{"name":"Denied"}',gen_random_uuid())->>'ok' is distinct from 'false' then
    raise exception 'Employee can create projects';
  end if;
  v_result:=public.main_workspace_task_command(v_work,'set_status',
    jsonb_build_object('task_id',v_task,'previous_status','todo','status','doing'),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'Status move failed: %',v_result; end if;
  v_result:=public.main_workspace_task_command(v_work,'comment',jsonb_build_object('task_id',v_task,'body','Left a message'),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'Comment failed: %',v_result; end if;
  v_result:=public.main_workspace_task_command(v_work,'watch',jsonb_build_object('task_id',v_task),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'Watch failed: %',v_result; end if;
  begin
    delete from public.workspace_tasks where id=v_task;
    raise exception 'Direct task deletion did not fail';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000003',true);
  if exists(select id from public.workspace_tasks where workspace_id=v_work)
    or exists(select id from public.workspace_task_comments where workspace_id=v_work)
    or exists(select task_id from public.workspace_task_watchers where workspace_id=v_work)
    or public.main_workspace_task_command(v_work,'set_status',jsonb_build_object('task_id',v_task,'status','done'),gen_random_uuid())->>'ok' is distinct from 'false'
    or public.main_workspace_task_command('qa-business-other','create_task',
      jsonb_build_object('title','Wrong project','project_id',v_project),gen_random_uuid())->>'ok' is distinct from 'false' then
    raise exception 'Cross-workspace task access was allowed';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
do $$
declare v_invoice uuid;
begin
  insert into public.invoices(workspace_id,number,created_by,currency,is_draft,subtotal,total,due_date)
    values('qa-business-task','TASK-FOLLOWUP-1','eeeeeeee-0000-4000-8000-000000000001','INR',false,100,100,current_date-5)
    returning id into v_invoice;
  if public.process_business_task_invoice_followups()<>0 then raise exception 'Task rule runs before opt-in'; end if;
  if public.main_workspace_task_command('qa-business-task','set_invoice_followups','{"enabled":true}',gen_random_uuid())->>'ok'
    is distinct from 'true' then raise exception 'Could not enable invoice task'; end if;
  if public.process_business_task_invoice_followups()<>1 or public.process_business_task_invoice_followups()<>0 then
    raise exception 'Invoice follow-up creation was not idempotent';
  end if;
  if (select count(*) from public.workspace_tasks where linked_entity_id=v_invoice)<>1
    or (select count(*) from public.workspace_audit_events where workspace_id='qa-business-task' and action='tasks.invoice_followup')<>1 then
    raise exception 'Follow-up task or its audit entry was missing';
  end if;
end;
$$;
rollback;
