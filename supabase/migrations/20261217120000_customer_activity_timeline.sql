begin;

create unique index if not exists clients_workspace_id_id_uq
  on public.clients (workspace_id, id);

create table if not exists public.workspace_client_activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  client_id uuid not null,
  activity_type text not null check (activity_type in ('note','call','email','meeting','task','follow_up','status_change')),
  subject text check (subject is null or char_length(subject) <= 160),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  occurred_at timestamptz not null default now(),
  due_at timestamptz,
  completed_at timestamptz,
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint workspace_client_activities_client_fk
    foreign key (workspace_id, client_id)
    references public.clients(workspace_id, id)
    on delete cascade
);

create index if not exists workspace_client_activities_timeline_idx
  on public.workspace_client_activities (workspace_id, client_id, occurred_at desc)
  where deleted_at is null;

create index if not exists workspace_client_activities_open_due_idx
  on public.workspace_client_activities (workspace_id, client_id, due_at)
  where deleted_at is null and completed_at is null and due_at is not null;

alter table public.workspace_client_activities enable row level security;

grant select, insert, update, delete on public.workspace_client_activities to authenticated;

drop policy if exists workspace_client_activities_read on public.workspace_client_activities;
create policy workspace_client_activities_read
  on public.workspace_client_activities
  for select to authenticated
  using (has_ws_role(workspace_id, array['admin'::app_role, 'manager'::app_role, 'employee'::app_role]));

drop policy if exists workspace_client_activities_insert on public.workspace_client_activities;
create policy workspace_client_activities_insert
  on public.workspace_client_activities
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and has_ws_role(workspace_id, array['admin'::app_role, 'manager'::app_role, 'employee'::app_role])
  );

drop policy if exists workspace_client_activities_update on public.workspace_client_activities;
create policy workspace_client_activities_update
  on public.workspace_client_activities
  for update to authenticated
  using (has_ws_role(workspace_id, array['admin'::app_role, 'manager'::app_role, 'employee'::app_role]))
  with check (has_ws_role(workspace_id, array['admin'::app_role, 'manager'::app_role, 'employee'::app_role]));

drop policy if exists workspace_client_activities_delete on public.workspace_client_activities;
create policy workspace_client_activities_delete
  on public.workspace_client_activities
  for delete to authenticated
  using (has_ws_role(workspace_id, array['admin'::app_role, 'manager'::app_role]));

comment on table public.workspace_client_activities is
  'Workspace-scoped customer timeline entries, tasks and follow-ups linked to canonical CRM clients.';

commit;
