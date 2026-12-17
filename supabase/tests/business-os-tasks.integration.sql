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
do $invoice_followup_test$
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
$invoice_followup_test$;

set local role authenticated;
do $project_execution_test$
declare
  v_work constant text:='qa-business-task';
  v_staff constant uuid:='eeeeeeee-0000-4000-8000-000000000002';
  v_project uuid;
  v_first uuid;
  v_second uuid;
  v_milestone uuid;
  v_result jsonb;
  v_open record;
begin
  select id into strict v_project from public.workspace_projects
    where workspace_id=v_work and name='Customer onboarding' and deleted_at is null;
  v_result:=public.main_workspace_task_command(v_work,'create_task',
    jsonb_build_object('title','Prepare kickoff','assignee',v_staff,'project_id',v_project),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'First project task failed: %',v_result; end if;
  v_first:=(v_result->>'id')::uuid;
  v_result:=public.main_workspace_task_command(v_work,'create_task',
    jsonb_build_object('title','Send welcome pack','assignee',v_staff,'project_id',v_project),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'Second project task failed: %',v_result; end if;
  v_second:=(v_result->>'id')::uuid;
  v_result:=public.main_workspace_project_execution(v_work,'create_milestone',
    jsonb_build_object('project_id',v_project,'title','Kickoff complete','due_date',current_date+7),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'Milestone creation failed: %',v_result; end if;
  v_milestone:=(v_result#>>'{data,id}')::uuid;
  if public.main_workspace_project_execution(v_work,'set_milestone_status',
    jsonb_build_object('milestone_id',v_milestone,'status','done'),gen_random_uuid())->>'ok' is distinct from 'true' then
    raise exception 'Milestone status update failed';
  end if;
  v_result:=public.main_workspace_project_execution(v_work,'add_dependency',
    jsonb_build_object('task_id',v_first,'depends_on_task_id',v_second),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'Dependency creation failed: %',v_result; end if;
  if public.main_workspace_project_execution(v_work,'add_dependency',
    jsonb_build_object('task_id',v_second,'depends_on_task_id',v_first),gen_random_uuid())->>'ok' is distinct from 'false' then
    raise exception 'Circular dependency was accepted';
  end if;
  v_result:=public.main_workspace_project_execution(v_work,'list',jsonb_build_object('project_id',v_project),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true'
    or jsonb_array_length(v_result#>'{data,milestones}')<>1
    or jsonb_array_length(v_result#>'{data,dependencies}')<>1
    or jsonb_array_length(v_result#>'{data,workload}')<1 then
    raise exception 'Project execution read did not return milestone, dependency and workload: %',v_result;
  end if;
  perform set_config('request.jwt.claim.sub',v_staff::text,true);
  if public.main_workspace_project_execution(v_work,'create_milestone',
    jsonb_build_object('project_id',v_project,'title','Unauthorized milestone'),gen_random_uuid())->>'ok' is distinct from 'false' then
    raise exception 'Non-manager created a milestone';
  end if;
  if (select count(*) from public.workspace_project_milestones where workspace_id=v_work and id=v_milestone)<>1
    or (select count(*) from public.workspace_task_dependencies where workspace_id=v_work and task_id=v_first)<>1 then
    raise exception 'Assigned employee could not read project execution records';
  end if;
  v_result:=public.main_workspace_project_execution(v_work,'list',jsonb_build_object('project_id',v_project),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true'
    or jsonb_array_length(v_result#>'{data,workload}')<>1
    or v_result#>>'{data,workload,0,user_id}'<>v_staff::text then
    raise exception 'Employee workload view exposed other members or omitted own workload: %',v_result;
  end if;
  v_result:=public.main_workspace_project_execution('qa-business-other','list','{}',gen_random_uuid());
  if v_result->>'ok' is distinct from 'false' then raise exception 'Cross-workspace project report was allowed'; end if;

  perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
  if public.main_workspace_project_execution(v_work,'rename_project',
    jsonb_build_object('project_id',v_project,'name','Customer onboarding updated'),gen_random_uuid())->>'ok' is distinct from 'true' then
    raise exception 'Project rename failed';
  end if;
  if public.main_workspace_project_execution(v_work,'archive_project',
    jsonb_build_object('project_id',v_project),gen_random_uuid())->>'ok' is distinct from 'false' then
    raise exception 'Project with open tasks was archived';
  end if;
  for v_open in select id,status from public.workspace_tasks
    where workspace_id=v_work and project_id=v_project and deleted_at is null and status<>'done'
  loop
    v_result:=public.main_workspace_task_command(v_work,'set_status',
      jsonb_build_object('task_id',v_open.id,'previous_status',v_open.status,'status','done'),gen_random_uuid());
    if v_result->>'ok' is distinct from 'true' then
      raise exception 'Could not complete task % before archive: %',v_open.id,v_result;
    end if;
  end loop;
  v_result:=public.main_workspace_project_execution(v_work,'archive_project',
    jsonb_build_object('project_id',v_project),gen_random_uuid());
  if v_result->>'ok' is distinct from 'true'
    or exists(select 1 from public.workspace_projects where workspace_id=v_work and id=v_project and deleted_at is null) then
    raise exception 'Completed project could not be archived: %, remaining tasks: %',v_result,
      (select jsonb_agg(jsonb_build_object('id',id,'status',status)) from public.workspace_tasks
        where workspace_id=v_work and project_id=v_project and deleted_at is null and status<>'done');
  end if;
end;
$project_execution_test$;
reset role;

rollback;
