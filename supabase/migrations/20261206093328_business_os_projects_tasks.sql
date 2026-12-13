begin;

alter table public.workspace_settings add column task_invoice_followups boolean not null default false,
  add column business_os_tasks_enabled boolean not null default true;

insert into public.workspace_permission_catalog(permission_key,label,description,default_roles,elevated) values
 ('tasks.read','View tasks','View your own and assigned tasks',array['admin','manager','accountant','employee','storekeeper']::app_role[],false),
 ('tasks.write','Work on tasks','Create tasks, comment and update an assigned task',array['admin','manager','accountant','employee','storekeeper']::app_role[],false),
 ('tasks.manage','Manage team tasks','Manage projects and assign or review team tasks',array['admin','manager']::app_role[],true)
on conflict (permission_key) do nothing;

-- Keep the existing allowed keys, adding only the Task permissions.
do $$
declare v_check text;
begin
  select pg_get_expr(conbin,conrelid) into strict v_check from pg_constraint
    where conrelid='public.workspace_permission_overrides'::regclass
      and conname='workspace_permission_overrides_permission_key_check';
  alter table public.workspace_permission_overrides drop constraint workspace_permission_overrides_permission_key_check;
  execute 'alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check check ('
    ||v_check||' or permission_key in (''tasks.read'',''tasks.write'',''tasks.manage''))';
end;
$$;

create table public.workspace_projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  name text not null check(length(btrim(name)) between 1 and 120),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique(workspace_id,id)
);
create unique index workspace_projects_active_name on public.workspace_projects(workspace_id,lower(name)) where deleted_at is null;

create table public.workspace_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  project_id uuid,
  title text not null check(length(btrim(title)) between 1 and 160),
  description text not null default '' check(length(description)<=4000),
  status text not null default 'todo' check(status in ('todo','doing','done')),
  priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
  due_date date check(due_date is null or isfinite(due_date)),
  assignee uuid not null references auth.users(id),
  linked_entity_type text check(linked_entity_type in ('invoice','customer','lead','ticket')),
  linked_entity_id uuid,
  request_key uuid not null,
  request_payload jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key(workspace_id,project_id) references public.workspace_projects(workspace_id,id),
  unique(workspace_id,id),
  unique(workspace_id,request_key),
  check((linked_entity_type is null)=(linked_entity_id is null))
);
create index workspace_tasks_assignee_due on public.workspace_tasks(workspace_id,assignee,due_date) where deleted_at is null and status<>'done';
create index workspace_tasks_link on public.workspace_tasks(workspace_id,linked_entity_type,linked_entity_id) where deleted_at is null;
create index workspace_tasks_project on public.workspace_tasks(workspace_id,project_id,status) where deleted_at is null;

create table public.workspace_task_comments (
  id uuid primary key,
  workspace_id text not null,
  task_id uuid not null,
  body text not null check(length(btrim(body)) between 1 and 2000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key(workspace_id,task_id) references public.workspace_tasks(workspace_id,id)
);
create index workspace_task_comments_active on public.workspace_task_comments(workspace_id,task_id,created_at) where deleted_at is null;

create table public.workspace_task_watchers (
  workspace_id text not null,
  task_id uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key(workspace_id,task_id) references public.workspace_tasks(workspace_id,id),
  primary key(workspace_id,task_id,created_by)
);

-- Private predicates look up the caller's current Team permissions. These
-- helpers return booleans and cannot act on behalf of another user.
create schema business_access;
create function business_access.business_task_permission(p_workspace text,p_permission text)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select auth.uid() is not null and p_permission in ('tasks.read','tasks.write','tasks.manage')
   and exists(select 1 from public.workspace_settings where workspace_id=p_workspace and business_os_tasks_enabled)
   and public.main_workspace_user_has_permission(p_workspace,auth.uid(),p_permission)
   and public.main_workspace_user_can_access_scope(p_workspace,auth.uid(),'workspace','*');
$$;
create function business_access.business_task_link_visible(p_workspace text,p_type text,p_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select case
   when p_type is null then p_id is null
   when not business_access.business_task_permission(p_workspace,'tasks.read') then false
   when not public.has_ws_role(p_workspace,array['admin','manager','accountant','employee']::app_role[]) then false
   when p_type='invoice' then exists(select 1 from public.invoices where workspace_id=p_workspace and id=p_id)
   when p_type='customer' then exists(select 1 from public.clients where workspace_id=p_workspace and id=p_id)
   when p_type='lead' then exists(select 1 from public.leads where workspace_id=p_workspace and id=p_id)
   else false end;
$$;
revoke all on function business_access.business_task_permission(text,text),business_access.business_task_link_visible(text,text,uuid) from public,anon,authenticated;
grant usage on schema business_access to authenticated;
grant execute on function business_access.business_task_permission(text,text),business_access.business_task_link_visible(text,text,uuid) to authenticated;

alter table public.workspace_projects enable row level security;
alter table public.workspace_tasks enable row level security;
alter table public.workspace_task_comments enable row level security;
alter table public.workspace_task_watchers enable row level security;
revoke all on public.workspace_projects,public.workspace_tasks,public.workspace_task_comments,public.workspace_task_watchers from public,anon,authenticated;
grant select on public.workspace_projects,public.workspace_task_comments,public.workspace_task_watchers to authenticated;
grant select(id,workspace_id,project_id,title,description,status,priority,due_date,assignee,linked_entity_type,linked_entity_id,created_by,created_at,updated_at,deleted_at)
  on public.workspace_tasks to authenticated;
create policy workspace_projects_read on public.workspace_projects for select to authenticated
  using(deleted_at is null and business_access.business_task_permission(workspace_id,'tasks.read'));
create policy workspace_tasks_read on public.workspace_tasks for select to authenticated
  using(deleted_at is null and business_access.business_task_permission(workspace_id,'tasks.read')
    and (created_by=(select auth.uid()) or assignee=(select auth.uid()) or business_access.business_task_permission(workspace_id,'tasks.manage'))
    and business_access.business_task_link_visible(workspace_id,linked_entity_type,linked_entity_id));
create policy workspace_task_comments_read on public.workspace_task_comments for select to authenticated
  using(deleted_at is null and exists(select 1 from public.workspace_tasks t where t.workspace_id=workspace_task_comments.workspace_id and t.id=workspace_task_comments.task_id));
create policy workspace_task_watchers_read on public.workspace_task_watchers for select to authenticated
  using(deleted_at is null and created_by=(select auth.uid())
    and exists(select 1 from public.workspace_tasks t where t.workspace_id=workspace_task_watchers.workspace_id and t.id=workspace_task_watchers.task_id));

-- Use one application command so writes and audit events commit together.
-- Direct Data API writes have no grants or policies.
create function public.main_workspace_task_command(p_workspace_id text,p_action text,p_values jsonb,p_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_task public.workspace_tasks%rowtype;
  v_comment public.workspace_task_comments%rowtype;
  v_id uuid;
  v_manage boolean;
  v_assignee uuid;
  v_project uuid;
  v_link uuid;
  v_type text;
  v_payload jsonb;
  v_changed boolean:=false;
  v_status text;
  v_name text;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin','manager','accountant','employee','storekeeper']::app_role[])
    or not business_access.business_task_permission(p_workspace_id,'tasks.read')
    or not business_access.business_task_permission(p_workspace_id,'tasks.write') then
    return jsonb_build_object('ok',false,'reason','Task access denied');
  end if;
  if jsonb_typeof(p_values) is distinct from 'object' or p_key is null or octet_length(p_values::text)>12500 then
    return jsonb_build_object('ok',false,'reason','Invalid task request');
  end if;
  v_manage:=business_access.business_task_permission(p_workspace_id,'tasks.manage');
  if p_action='set_invoice_followups' then
    if not v_manage or jsonb_typeof(p_values->'enabled') is distinct from 'boolean' then
      return jsonb_build_object('ok',false,'reason','Only a task manager can change invoice follow-ups');
    end if;
    update public.workspace_settings set task_invoice_followups=(p_values->>'enabled')::boolean
      where workspace_id=p_workspace_id and task_invoice_followups is distinct from (p_values->>'enabled')::boolean;
    v_changed:=found;
  elsif p_action='create_project' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a task manager can create a project'); end if;
    v_name:=btrim(p_values->>'name');
    insert into public.workspace_projects(id,workspace_id,name,created_by)
      values(p_key,p_workspace_id,v_name,v_actor) on conflict(id) do nothing
      returning id into v_id;
    if v_id is null and not exists(select 1 from public.workspace_projects
        where id=p_key and workspace_id=p_workspace_id and name=v_name and created_by=v_actor and deleted_at is null) then
      return jsonb_build_object('ok',false,'reason','Project retry changed');
    end if;
    v_changed:=v_id is not null;
    v_id:=p_key;
  elsif p_action='create_task' then
    v_assignee:=coalesce(nullif(p_values->>'assignee','')::uuid,v_actor);
    v_project:=nullif(p_values->>'project_id','')::uuid;
    v_link:=nullif(p_values->>'linked_entity_id','')::uuid;
    v_type:=nullif(p_values->>'linked_entity_type','');
    if (v_assignee<>v_actor and not v_manage) or not exists(select 1 from public.workspace_members
      where workspace_id=p_workspace_id and user_id=v_assignee and status='active')
      or not public.main_workspace_user_has_permission(p_workspace_id,v_assignee,'tasks.read')
      or not public.main_workspace_user_can_access_scope(p_workspace_id,v_assignee,'workspace','*')
      or not business_access.business_task_link_visible(p_workspace_id,v_type,v_link)
      or (v_project is not null and not exists(select 1 from public.workspace_projects where workspace_id=p_workspace_id and id=v_project and deleted_at is null)) then
      return jsonb_build_object('ok',false,'reason','The assignee, project or linked record is unavailable');
    end if;
    if v_type is not null and v_assignee<>v_actor and not exists(select 1 from public.workspace_members
      where workspace_id=p_workspace_id and user_id=v_assignee and status='active' and role in ('admin','manager','accountant','employee')) then
      return jsonb_build_object('ok',false,'reason','The assignee cannot read the linked record');
    end if;
    v_payload:=jsonb_build_array(v_assignee,v_project,v_type,v_link,btrim(p_values->>'title'),
      coalesce(p_values->>'description',''),coalesce(p_values->>'priority','normal'),nullif(p_values->>'due_date','')::date);
    insert into public.workspace_tasks(workspace_id,project_id,title,description,priority,due_date,assignee,
      linked_entity_type,linked_entity_id,request_key,request_payload,created_by)
    values(p_workspace_id,v_project,btrim(p_values->>'title'),coalesce(p_values->>'description',''),
      coalesce(p_values->>'priority','normal'),nullif(p_values->>'due_date','')::date,v_assignee,
      v_type,v_link,p_key,v_payload,v_actor)
    on conflict(workspace_id,request_key) do nothing returning id into v_id;
    v_changed:=v_id is not null;
    if not v_changed then
      select * into v_task from public.workspace_tasks where workspace_id=p_workspace_id and request_key=p_key;
      if v_task.created_by<>v_actor or v_task.deleted_at is not null or v_task.request_payload is distinct from v_payload then
        return jsonb_build_object('ok',false,'reason','Task retry changed');
      end if;
      v_id:=v_task.id;
    end if;
  elsif p_action in ('set_status','comment','watch','unwatch') then
    v_id:=(p_values->>'task_id')::uuid;
    select * into v_task from public.workspace_tasks where workspace_id=p_workspace_id and id=v_id and deleted_at is null
      and (created_by=v_actor or assignee=v_actor or v_manage) for update;
    if not found or not business_access.business_task_link_visible(p_workspace_id,v_task.linked_entity_type,v_task.linked_entity_id) then
      return jsonb_build_object('ok',false,'reason','Task unavailable');
    end if;
    if p_action='set_status' then
      v_status:=p_values->>'status';
      if v_status is null or v_status not in ('todo','doing','done') then
        return jsonb_build_object('ok',false,'reason','Choose an available task status');
      end if;
      if v_task.status is distinct from p_values->>'previous_status' and v_task.status<>v_status then
        return jsonb_build_object('ok',false,'reason','This task changed. Refresh and try again');
      end if;
      update public.workspace_tasks set status=v_status,updated_at=now() where id=v_id and status<>v_status;
      v_changed:=found;
    elsif p_action='comment' then
      v_name:=btrim(p_values->>'body');
      insert into public.workspace_task_comments(id,workspace_id,task_id,body,created_by)
        values(p_key,p_workspace_id,v_id,v_name,v_actor) on conflict(id) do nothing;
      v_changed:=found;
      if not v_changed then
        select * into v_comment from public.workspace_task_comments where id=p_key;
        if v_comment.workspace_id is distinct from p_workspace_id or v_comment.task_id is distinct from v_id
          or v_comment.created_by is distinct from v_actor or v_comment.body is distinct from v_name or v_comment.deleted_at is not null then
          return jsonb_build_object('ok',false,'reason','Comment retry changed');
        end if;
      end if;
    elsif p_action='watch' then
      insert into public.workspace_task_watchers(workspace_id,task_id,created_by) values(p_workspace_id,v_id,v_actor)
        on conflict(workspace_id,task_id,created_by) do update set deleted_at=null,updated_at=now()
        where workspace_task_watchers.deleted_at is not null;
      v_changed:=found;
    else
      update public.workspace_task_watchers set deleted_at=now(),updated_at=now()
        where workspace_id=p_workspace_id and task_id=v_id and created_by=v_actor and deleted_at is null;
      v_changed:=found;
    end if;
  else
    return jsonb_build_object('ok',false,'reason','Unsupported task action');
  end if;
  if v_changed then
    insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
      values(p_workspace_id,v_actor,'tasks.'||p_action,case when p_action='create_project' then 'project' else 'task' end,
        coalesce(v_id::text,p_workspace_id),jsonb_build_object('status',v_status,'enabled',p_values->'enabled'));
  end if;
  return jsonb_build_object('ok',true,'id',v_id,'changed',v_changed);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
  or check_violation or not_null_violation or unique_violation then
  return jsonb_build_object('ok',false,'reason','Check the task details and try again');
end;
$$;
revoke all on function public.main_workspace_task_command(text,text,jsonb,uuid) from public,anon;
grant execute on function public.main_workspace_task_command(text,text,jsonb,uuid) to authenticated;

-- The scheduler invokes this fixed query without accepting any tenant inputs.
-- Each enabled workspace gets at most one open follow-up per invoice.
create function public.process_business_task_invoice_followups()
returns integer language plpgsql security invoker set search_path=pg_catalog,public
as $$
declare v_count integer;
begin
  with due as materialized (
    select i.workspace_id,i.id,s.created_by,i.due_date,md5('business-task-invoice:'||i.id)::uuid as retry_key
    from public.invoices i join public.workspace_settings s on s.workspace_id=i.workspace_id
    where s.business_os_tasks_enabled and s.task_invoice_followups and not i.is_draft and i.status='Pending'
      and i.due_date<=(now() at time zone case s.country_code
        when 'IN' then 'Asia/Kolkata' when 'US' then 'America/New_York' when 'GB' then 'Europe/London'
        when 'AE' then 'Asia/Dubai' when 'CA' then 'America/Toronto' when 'AU' then 'Australia/Sydney'
        when 'SG' then 'Asia/Singapore' else 'UTC' end)::date-3
      and public.main_workspace_user_has_permission(i.workspace_id,s.created_by,'tasks.read')
      and public.main_workspace_user_can_access_scope(i.workspace_id,s.created_by,'workspace','*')
      and not exists(select 1 from public.workspace_tasks t where t.workspace_id=i.workspace_id
        and t.request_key=md5('business-task-invoice:'||i.id)::uuid)
    order by i.due_date,i.id limit 100 for update of i skip locked
  ), created as (
    insert into public.workspace_tasks(workspace_id,title,description,priority,due_date,assignee,
      linked_entity_type,linked_entity_id,request_key,request_payload,created_by)
    select workspace_id,'Follow up overdue invoice','Check payment status before contacting the customer.',
      'normal',due_date+3,created_by,'invoice',id,retry_key,jsonb_build_object('invoice_id',id),created_by
    from due on conflict(workspace_id,request_key) do nothing returning workspace_id,id,linked_entity_id
  )
  insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id,metadata)
    select workspace_id,'tasks.invoice_followup','task',id::text,jsonb_build_object('invoice_id',linked_entity_id) from created;
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;
revoke all on function public.process_business_task_invoice_followups() from public,anon,authenticated;
select cron.schedule('plivex-business-task-invoice-followups','23 * * * *','select public.process_business_task_invoice_followups();');

commit;
