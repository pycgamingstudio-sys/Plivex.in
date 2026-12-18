begin;

create table public.workspace_project_milestones (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  project_id uuid not null,
  title text not null check(length(btrim(title)) between 1 and 160),
  due_date date check(due_date is null or isfinite(due_date)),
  status text not null default 'todo' check(status in ('todo','doing','done')),
  request_key uuid not null,
  request_payload jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key(workspace_id,project_id) references public.workspace_projects(workspace_id,id),
  unique(workspace_id,id),
  unique(workspace_id,request_key)
);
create index workspace_project_milestones_active
  on public.workspace_project_milestones(workspace_id,project_id,due_date)
  where deleted_at is null;

create table public.workspace_task_dependencies (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  task_id uuid not null,
  depends_on_task_id uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key(workspace_id,task_id) references public.workspace_tasks(workspace_id,id),
  foreign key(workspace_id,depends_on_task_id) references public.workspace_tasks(workspace_id,id),
  unique(workspace_id,task_id,depends_on_task_id),
  check(task_id<>depends_on_task_id)
);
create index workspace_task_dependencies_active
  on public.workspace_task_dependencies(workspace_id,task_id)
  where deleted_at is null;
create index workspace_task_dependencies_reverse_active
  on public.workspace_task_dependencies(workspace_id,depends_on_task_id)
  where deleted_at is null;

alter table public.workspace_project_milestones enable row level security;
alter table public.workspace_task_dependencies enable row level security;
revoke all on public.workspace_project_milestones,public.workspace_task_dependencies from public,anon,authenticated;
grant select on public.workspace_project_milestones,public.workspace_task_dependencies to authenticated;

create policy workspace_project_milestones_read on public.workspace_project_milestones
  for select to authenticated using (
    deleted_at is null
    and business_access.business_task_permission(workspace_id,'tasks.read')
    and exists(select 1 from public.workspace_projects p
      where p.workspace_id=workspace_project_milestones.workspace_id
        and p.id=workspace_project_milestones.project_id and p.deleted_at is null)
  );
create policy workspace_task_dependencies_read on public.workspace_task_dependencies
  for select to authenticated using (
    deleted_at is null
    and business_access.business_task_permission(workspace_id,'tasks.read')
    and exists(select 1 from public.workspace_tasks t
      where t.workspace_id=workspace_task_dependencies.workspace_id and t.id=workspace_task_dependencies.task_id)
    and exists(select 1 from public.workspace_tasks t
      where t.workspace_id=workspace_task_dependencies.workspace_id and t.id=workspace_task_dependencies.depends_on_task_id)
  );

create or replace function public.main_workspace_project_execution(
  p_workspace_id text, p_action text, p_values jsonb, p_key uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,business_access
as $$
declare
  v_actor uuid:=auth.uid();
  v_manage boolean;
  v_project uuid;
  v_task uuid;
  v_depends uuid;
  v_milestone uuid;
  v_title text;
  v_due date;
  v_status text;
  v_payload jsonb;
  v_result jsonb;
  v_changed boolean:=false;
begin
  if v_actor is null
    or not public.has_ws_role(p_workspace_id,array['admin','manager','accountant','employee','storekeeper']::app_role[])
    or not business_access.business_task_permission(p_workspace_id,'tasks.read') then
    return jsonb_build_object('ok',false,'reason','Project access denied');
  end if;
  if jsonb_typeof(p_values) is distinct from 'object'
    or octet_length(p_values::text)>8000 then
    return jsonb_build_object('ok',false,'reason','Invalid project request');
  end if;
  v_manage:=business_access.business_task_permission(p_workspace_id,'tasks.manage');

  if p_action='list' then
    v_project:=nullif(p_values->>'project_id','')::uuid;
    if v_project is not null and not exists(select 1 from public.workspace_projects
      where workspace_id=p_workspace_id and id=v_project and deleted_at is null) then
      return jsonb_build_object('ok',false,'reason','Project unavailable');
    end if;
    select jsonb_build_object(
      'milestones',coalesce((select jsonb_agg(jsonb_build_object(
        'id',m.id,'title',m.title,'due_date',m.due_date,'status',m.status
      ) order by m.due_date nulls last,m.created_at)
        from public.workspace_project_milestones m
        where m.workspace_id=p_workspace_id and m.project_id=v_project and m.deleted_at is null),'[]'::jsonb),
      'summary',(select jsonb_build_object(
        'total',count(*),
        'completed',count(*) filter(where t.status='done'),
        'overdue',count(*) filter(where t.status<>'done' and t.due_date < (now() at time zone
          case s.country_code when 'IN' then 'Asia/Kolkata' when 'US' then 'America/New_York'
          when 'GB' then 'Europe/London' when 'AE' then 'Asia/Dubai' when 'CA' then 'America/Toronto'
          when 'AU' then 'Australia/Sydney' when 'SG' then 'Asia/Singapore' else 'UTC' end)::date),
        'progress_percent',case when count(*)=0 then 0
          else round(count(*) filter(where t.status='done')*100.0/count(*))::integer end
      ) from public.workspace_tasks t join public.workspace_settings s on s.workspace_id=t.workspace_id
        where t.workspace_id=p_workspace_id and t.deleted_at is null
          and (v_project is null or t.project_id=v_project)
          and business_access.business_task_link_visible(p_workspace_id,t.linked_entity_type,t.linked_entity_id)),
      'dependencies',coalesce((select jsonb_agg(jsonb_build_object(
        'id',d.id,'task_id',d.task_id,'task_title',t.title,
        'depends_on_task_id',d.depends_on_task_id,'depends_on_title',p.title
      ) order by t.title,p.title)
        from public.workspace_task_dependencies d
        join public.workspace_tasks t on t.workspace_id=d.workspace_id and t.id=d.task_id
        join public.workspace_tasks p on p.workspace_id=d.workspace_id and p.id=d.depends_on_task_id
        where d.workspace_id=p_workspace_id and d.deleted_at is null
          and (v_project is null or (t.project_id=v_project and p.project_id=v_project))
          and (v_manage or t.created_by=v_actor or t.assignee=v_actor)
          and business_access.business_task_link_visible(p_workspace_id,t.linked_entity_type,t.linked_entity_id)
          and business_access.business_task_link_visible(p_workspace_id,p.linked_entity_type,p.linked_entity_id)
      ),'[]'::jsonb),
      'workload',coalesce((select jsonb_agg(jsonb_build_object(
        'user_id',w.user_id,'name',w.name,'open_tasks',w.open_tasks,
        'doing_tasks',w.doing_tasks,'overdue_tasks',w.overdue_tasks
      ) order by w.open_tasks desc,w.name)
        from (
          select m.user_id,m.name,
            count(t.id) filter(where t.status<>'done') as open_tasks,
            count(t.id) filter(where t.status='doing') as doing_tasks,
            count(t.id) filter(where t.status<>'done' and t.due_date < (now() at time zone
              case s.country_code when 'IN' then 'Asia/Kolkata' when 'US' then 'America/New_York'
              when 'GB' then 'Europe/London' when 'AE' then 'Asia/Dubai' when 'CA' then 'America/Toronto'
              when 'AU' then 'Australia/Sydney' when 'SG' then 'Asia/Singapore' else 'UTC' end)::date) as overdue_tasks
          from public.workspace_members m
          join public.workspace_settings s on s.workspace_id=m.workspace_id
          left join public.workspace_tasks t on t.workspace_id=m.workspace_id and t.assignee=m.user_id
            and t.deleted_at is null and (v_project is null or t.project_id=v_project)
            and business_access.business_task_link_visible(p_workspace_id,t.linked_entity_type,t.linked_entity_id)
          where m.workspace_id=p_workspace_id and m.status='active'
            and (v_manage or m.user_id=v_actor)
          group by m.user_id,m.name,s.country_code
        ) w
      ),'[]'::jsonb)
    ) into v_result;
    return jsonb_build_object('ok',true,'data',v_result);
  elsif p_action='rename_project' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a task manager can rename a project'); end if;
    v_project:=(p_values->>'project_id')::uuid;
    v_title:=btrim(p_values->>'name');
    if v_title is null or length(v_title) not between 1 and 120 then
      return jsonb_build_object('ok',false,'reason','Project name must be between 1 and 120 characters');
    end if;
    update public.workspace_projects set name=v_title,updated_at=now()
      where workspace_id=p_workspace_id and id=v_project and deleted_at is null and name is distinct from v_title;
    v_changed:=found;
    if not exists(select 1 from public.workspace_projects where workspace_id=p_workspace_id and id=v_project and deleted_at is null) then
      return jsonb_build_object('ok',false,'reason','Project unavailable');
    end if;
    v_result:=jsonb_build_object('id',v_project,'name',v_title);
  elsif p_action='archive_project' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a task manager can archive a project'); end if;
    v_project:=(p_values->>'project_id')::uuid;
    if not exists(select 1 from public.workspace_projects where workspace_id=p_workspace_id and id=v_project and deleted_at is null) then
      return jsonb_build_object('ok',false,'reason','Project unavailable');
    end if;
    if exists(select 1 from public.workspace_tasks where workspace_id=p_workspace_id and project_id=v_project
      and deleted_at is null and status<>'done') then
      return jsonb_build_object('ok',false,'reason','Complete or move open tasks before archiving this project');
    end if;
    update public.workspace_projects set deleted_at=now(),updated_at=now()
      where workspace_id=p_workspace_id and id=v_project and deleted_at is null;
    v_changed:=found;
    v_result:=jsonb_build_object('id',v_project);
  elsif p_action='create_milestone' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a task manager can create milestones'); end if;
    if p_key is null then return jsonb_build_object('ok',false,'reason','A retry key is required'); end if;
    v_project:=nullif(p_values->>'project_id','')::uuid;
    v_title:=btrim(p_values->>'title');
    v_due:=nullif(p_values->>'due_date','')::date;
    if v_project is null or v_title is null or length(v_title) not between 1 and 160
      or not exists(select 1 from public.workspace_projects where workspace_id=p_workspace_id and id=v_project and deleted_at is null) then
      return jsonb_build_object('ok',false,'reason','Check the project and milestone details');
    end if;
    v_payload:=jsonb_build_array(v_project,v_title,v_due);
    insert into public.workspace_project_milestones(workspace_id,project_id,title,due_date,request_key,request_payload,created_by)
      values(p_workspace_id,v_project,v_title,v_due,p_key,v_payload,v_actor)
      on conflict(workspace_id,request_key) do nothing returning id into v_milestone;
    v_changed:=v_milestone is not null;
    if not v_changed then
      select id into v_milestone from public.workspace_project_milestones
        where workspace_id=p_workspace_id and request_key=p_key and created_by=v_actor
          and request_payload=v_payload and deleted_at is null;
      if v_milestone is null then return jsonb_build_object('ok',false,'reason','Milestone retry changed'); end if;
    end if;
    v_result:=jsonb_build_object('id',v_milestone);
  elsif p_action='set_milestone_status' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a task manager can update milestones'); end if;
    v_milestone:=(p_values->>'milestone_id')::uuid;
    v_status:=p_values->>'status';
    if v_status not in ('todo','doing','done') then
      return jsonb_build_object('ok',false,'reason','Choose a valid milestone status');
    end if;
    update public.workspace_project_milestones set status=v_status,updated_at=now()
      where workspace_id=p_workspace_id and id=v_milestone and deleted_at is null and status is distinct from v_status;
    v_changed:=found;
    if not exists(select 1 from public.workspace_project_milestones
      where workspace_id=p_workspace_id and id=v_milestone and deleted_at is null) then
      return jsonb_build_object('ok',false,'reason','Milestone unavailable');
    end if;
    v_result:=jsonb_build_object('id',v_milestone);
  elsif p_action='add_dependency' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a task manager can manage dependencies'); end if;
    perform pg_advisory_xact_lock(hashtextextended('workspace-task-dependencies:'||p_workspace_id,0));
    v_task:=(p_values->>'task_id')::uuid;
    v_depends:=(p_values->>'depends_on_task_id')::uuid;
    if v_task=v_depends or not exists(select 1 from public.workspace_tasks
      where workspace_id=p_workspace_id and id=v_task and deleted_at is null and project_id is not null)
      or not exists(select 1 from public.workspace_tasks
      where workspace_id=p_workspace_id and id=v_depends and deleted_at is null
        and project_id=(select t.project_id from public.workspace_tasks t
          where t.workspace_id=p_workspace_id and t.id=v_task and t.deleted_at is null)) then
      return jsonb_build_object('ok',false,'reason','Both tasks must belong to the same active project and be different');
    end if;
    if exists(with recursive chain(id) as (
      select v_depends
      union
      select d.depends_on_task_id from public.workspace_task_dependencies d
        join chain c on d.task_id=c.id
        where d.workspace_id=p_workspace_id and d.deleted_at is null
    ) select 1 from chain where id=v_task) then
      return jsonb_build_object('ok',false,'reason','This dependency would create a cycle');
    end if;
    insert into public.workspace_task_dependencies(workspace_id,task_id,depends_on_task_id,created_by)
      values(p_workspace_id,v_task,v_depends,v_actor)
      on conflict(workspace_id,task_id,depends_on_task_id) do update
        set deleted_at=null,updated_at=now(),created_by=excluded.created_by
        where workspace_task_dependencies.deleted_at is not null;
    v_changed:=found;
    v_result:=jsonb_build_object('task_id',v_task,'depends_on_task_id',v_depends);
  elsif p_action='remove_dependency' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a task manager can manage dependencies'); end if;
    perform pg_advisory_xact_lock(hashtextextended('workspace-task-dependencies:'||p_workspace_id,0));
    v_task:=(p_values->>'task_id')::uuid;
    v_depends:=(p_values->>'depends_on_task_id')::uuid;
    update public.workspace_task_dependencies set deleted_at=now(),updated_at=now()
      where workspace_id=p_workspace_id and task_id=v_task and depends_on_task_id=v_depends and deleted_at is null;
    v_changed:=found;
    v_result:=jsonb_build_object('task_id',v_task,'depends_on_task_id',v_depends);
  else
    return jsonb_build_object('ok',false,'reason','Unsupported project action');
  end if;

  if v_changed then
    insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
      values(p_workspace_id,v_actor,'tasks.project.'||p_action,
        case when p_action like '%milestone%' then 'project_milestone'
          when p_action in ('rename_project','archive_project') then 'project' else 'task_dependency' end,
        coalesce(v_milestone,v_task,v_project)::text,
        coalesce(v_result,'{}'::jsonb));
  end if;
  return jsonb_build_object('ok',true,'changed',v_changed,'data',v_result);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
  or check_violation or not_null_violation or unique_violation then
  return jsonb_build_object('ok',false,'reason','Check the project details and try again');
end;
$$;
revoke all on function public.main_workspace_project_execution(text,text,jsonb,uuid) from public,anon;
grant execute on function public.main_workspace_project_execution(text,text,jsonb,uuid) to authenticated;

commit;
