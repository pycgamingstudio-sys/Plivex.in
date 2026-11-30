-- Persistent Plivex Nova workspace data with workspace isolation and owner-scoped conversations.
begin;

create table if not exists public.nova_projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);

create table if not exists public.nova_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  title text not null default 'New chat' check (char_length(title) <= 200),
  visibility text not null default 'private' check (visibility in ('private','workspace')),
  archived_at timestamptz,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  constraint nova_conversations_project_workspace_fk
    foreign key (project_id, workspace_id)
    references public.nova_projects(id, workspace_id) on delete set null (project_id)
);

create table if not exists public.nova_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  conversation_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null default '',
  blocks jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  status text not null default 'complete' check (status in ('pending','complete','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nova_messages_conversation_workspace_fk
    foreign key (conversation_id, workspace_id)
    references public.nova_conversations(id, workspace_id) on delete cascade
);

create table if not exists public.nova_memories (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  scope text not null default 'personal' check (scope in ('personal','workspace','project')),
  project_id uuid,
  memory_type text not null default 'business_context' check (char_length(memory_type) between 1 and 60),
  content text not null check (char_length(btrim(content)) between 1 and 4000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nova_memories_project_scope_check check (
    (scope = 'project' and project_id is not null) or
    (scope <> 'project' and project_id is null)
  ),
  constraint nova_memories_project_workspace_fk
    foreign key (project_id, workspace_id)
    references public.nova_projects(id, workspace_id) on delete cascade
);

create table if not exists public.nova_scheduled_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  prompt text not null check (char_length(btrim(prompt)) between 1 and 2000),
  schedule_kind text not null default 'daily' check (schedule_kind in ('once','daily','weekly','monthly','custom')),
  cron_expression text,
  run_at timestamptz,
  timezone text not null default 'Asia/Kolkata',
  enabled boolean not null default true,
  approval_required boolean not null default true,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text not null default 'scheduled' check (last_status in ('scheduled','running','succeeded','failed','needs_approval','paused')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  constraint nova_scheduled_tasks_project_workspace_fk
    foreign key (project_id, workspace_id)
    references public.nova_projects(id, workspace_id) on delete set null (project_id),
  constraint nova_scheduled_tasks_schedule_check check (
    (schedule_kind = 'once' and run_at is not null) or
    (schedule_kind <> 'once')
  )
);

create table if not exists public.nova_task_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','needs_approval','cancelled')),
  idempotency_key text not null,
  result jsonb,
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint nova_task_runs_task_workspace_fk
    foreign key (task_id, workspace_id)
    references public.nova_scheduled_tasks(id, workspace_id) on delete cascade,
  unique (workspace_id, idempotency_key)
);

create index if not exists nova_projects_workspace_created_idx
  on public.nova_projects(workspace_id, created_by, updated_at desc);
create index if not exists nova_conversations_owner_recent_idx
  on public.nova_conversations(workspace_id, user_id, last_message_at desc)
  where archived_at is null;
create index if not exists nova_conversations_project_idx
  on public.nova_conversations(workspace_id, project_id, last_message_at desc);
create index if not exists nova_messages_conversation_created_idx
  on public.nova_messages(workspace_id, conversation_id, created_at, id);
create index if not exists nova_messages_content_fts_idx
  on public.nova_messages using gin (to_tsvector('simple', coalesce(content, '')));
create index if not exists nova_memories_scope_idx
  on public.nova_memories(workspace_id, scope, created_by, updated_at desc);
create index if not exists nova_scheduled_tasks_due_idx
  on public.nova_scheduled_tasks(next_run_at)
  where enabled = true;
create index if not exists nova_task_runs_task_recent_idx
  on public.nova_task_runs(workspace_id, task_id, created_at desc);

alter table public.nova_projects enable row level security;
alter table public.nova_conversations enable row level security;
alter table public.nova_messages enable row level security;
alter table public.nova_memories enable row level security;
alter table public.nova_scheduled_tasks enable row level security;
alter table public.nova_task_runs enable row level security;

drop policy if exists nova_projects_read_workspace on public.nova_projects;
create policy nova_projects_read_workspace on public.nova_projects
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_projects_insert_owner on public.nova_projects;
create policy nova_projects_insert_owner on public.nova_projects
for insert to authenticated
with check (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_projects_update_owner_or_admin on public.nova_projects;
create policy nova_projects_update_owner_or_admin on public.nova_projects
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (created_by = (select auth.uid()) or (select public.has_ws_role(workspace_id, array['admin']::public.app_role[])))
)
with check (
  workspace_id = (select public.current_workspace_id())
  and (created_by = (select auth.uid()) or (select public.has_ws_role(workspace_id, array['admin']::public.app_role[])))
);
drop policy if exists nova_projects_delete_owner_or_admin on public.nova_projects;
create policy nova_projects_delete_owner_or_admin on public.nova_projects
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (created_by = (select auth.uid()) or (select public.has_ws_role(workspace_id, array['admin']::public.app_role[])))
);

drop policy if exists nova_conversations_read_owner on public.nova_conversations;
create policy nova_conversations_read_owner on public.nova_conversations
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_conversations_insert_owner on public.nova_conversations;
create policy nova_conversations_insert_owner on public.nova_conversations
for insert to authenticated
with check (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_conversations_update_owner on public.nova_conversations;
create policy nova_conversations_update_owner on public.nova_conversations
for update to authenticated
using (workspace_id = (select public.current_workspace_id()) and user_id = (select auth.uid()))
with check (workspace_id = (select public.current_workspace_id()) and user_id = (select auth.uid()));
drop policy if exists nova_conversations_delete_owner on public.nova_conversations;
create policy nova_conversations_delete_owner on public.nova_conversations
for delete to authenticated
using (workspace_id = (select public.current_workspace_id()) and user_id = (select auth.uid()));

drop policy if exists nova_messages_read_conversation_owner on public.nova_messages;
create policy nova_messages_read_conversation_owner on public.nova_messages
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);
drop policy if exists nova_messages_insert_conversation_owner on public.nova_messages;
create policy nova_messages_insert_conversation_owner on public.nova_messages
for insert to authenticated
with check (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);
drop policy if exists nova_messages_update_conversation_owner on public.nova_messages;
create policy nova_messages_update_conversation_owner on public.nova_messages
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
)
with check (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);
drop policy if exists nova_messages_delete_conversation_owner on public.nova_messages;
create policy nova_messages_delete_conversation_owner on public.nova_messages
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);

drop policy if exists nova_memories_read_scope on public.nova_memories;
create policy nova_memories_read_scope on public.nova_memories
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (
    (scope = 'personal' and created_by = (select auth.uid()))
    or (scope in ('workspace','project') and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[])))
  )
);
drop policy if exists nova_memories_insert_scope on public.nova_memories;
create policy nova_memories_insert_scope on public.nova_memories
for insert to authenticated
with check (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (
    scope = 'personal'
    or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin','manager']::public.app_role[])))
    or (scope = 'project' and (select public.has_ws_role(workspace_id, array['admin','manager','employee']::public.app_role[])))
  )
);
drop policy if exists nova_memories_update_owner on public.nova_memories;
create policy nova_memories_update_owner on public.nova_memories
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (created_by = (select auth.uid()) or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin']::public.app_role[]))))
)
with check (
  workspace_id = (select public.current_workspace_id())
  and (created_by = (select auth.uid()) or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin']::public.app_role[]))))
);
drop policy if exists nova_memories_delete_owner on public.nova_memories;
create policy nova_memories_delete_owner on public.nova_memories
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (created_by = (select auth.uid()) or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin']::public.app_role[]))))
);

drop policy if exists nova_scheduled_tasks_read_owner on public.nova_scheduled_tasks;
create policy nova_scheduled_tasks_read_owner on public.nova_scheduled_tasks
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_scheduled_tasks_insert_owner on public.nova_scheduled_tasks;
create policy nova_scheduled_tasks_insert_owner on public.nova_scheduled_tasks
for insert to authenticated
with check (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_scheduled_tasks_update_owner on public.nova_scheduled_tasks;
create policy nova_scheduled_tasks_update_owner on public.nova_scheduled_tasks
for update to authenticated
using (workspace_id = (select public.current_workspace_id()) and created_by = (select auth.uid()))
with check (workspace_id = (select public.current_workspace_id()) and created_by = (select auth.uid()));
drop policy if exists nova_scheduled_tasks_delete_owner on public.nova_scheduled_tasks;
create policy nova_scheduled_tasks_delete_owner on public.nova_scheduled_tasks
for delete to authenticated
using (workspace_id = (select public.current_workspace_id()) and created_by = (select auth.uid()));

drop policy if exists nova_task_runs_read_owner on public.nova_task_runs;
create policy nova_task_runs_read_owner on public.nova_task_runs
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);

grant select, insert, update, delete on public.nova_projects to authenticated;
grant select, insert, update, delete on public.nova_conversations to authenticated;
grant select, insert, update, delete on public.nova_messages to authenticated;
grant select, insert, update, delete on public.nova_memories to authenticated;
grant select, insert, update, delete on public.nova_scheduled_tasks to authenticated;
grant select on public.nova_task_runs to authenticated;
revoke all on public.nova_projects, public.nova_conversations, public.nova_messages,
  public.nova_memories, public.nova_scheduled_tasks, public.nova_task_runs from anon;

create or replace function public.nova_search_messages(p_query text, p_limit integer default 30)
returns table (
  message_id uuid,
  conversation_id uuid,
  title text,
  snippet text,
  message_created_at timestamptz
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $function$
  select m.id, c.id, c.title, left(m.content, 240), m.created_at
  from public.nova_messages m
  join public.nova_conversations c
    on c.id = m.conversation_id and c.workspace_id = m.workspace_id
  where m.workspace_id = (select public.current_workspace_id())
    and c.workspace_id = (select public.current_workspace_id())
    and m.user_id = (select auth.uid())
    and c.user_id = (select auth.uid())
    and nullif(btrim(p_query), '') is not null
    and (
      to_tsvector('simple', coalesce(m.content, '')) @@ plainto_tsquery('simple', p_query)
      or m.content ilike '%' || left(btrim(p_query), 120) || '%'
    )
  order by ts_rank(to_tsvector('simple', coalesce(m.content, '')), plainto_tsquery('simple', p_query)) desc,
           m.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$function$;

revoke all on function public.nova_search_messages(text, integer) from public, anon;
grant execute on function public.nova_search_messages(text, integer) to authenticated;

commit;