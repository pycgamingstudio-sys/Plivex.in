begin;
create table public.workspace_setup_progress (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  scope text not null check(length(scope) between 1 and 140),
  state jsonb not null check(jsonb_typeof(state)='object' and octet_length(state::text)<12000),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id,scope)
);
alter table public.workspace_setup_progress enable row level security;
revoke all on public.workspace_setup_progress from public,anon,authenticated;
grant select,insert,update,delete on public.workspace_setup_progress to authenticated;
create policy own_checkpoint on public.workspace_setup_progress for all to authenticated
 using(user_id=auth.uid()) with check(user_id=auth.uid());

create table public.workspace_setup_events (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  scope text not null check(length(scope) between 1 and 140),
  step text not null check(length(step) between 1 and 60),
  event text not null check(event in ('viewed','completed','skipped','first_invoice_created','first_invoice_sent')),
  occurred_at timestamptz not null default clock_timestamp(),
  primary key(user_id,scope,step,event)
);
alter table public.workspace_setup_events enable row level security;
revoke all on public.workspace_setup_events from public,anon,authenticated;
grant select,insert(scope,step,event) on public.workspace_setup_events to authenticated;
create policy own_event on public.workspace_setup_events for all to authenticated
 using(user_id=auth.uid()) with check(user_id=auth.uid());

create function public.workspace_peer_directory() returns jsonb
language sql stable security definer set search_path = '' as $$
 with me as (
  select m.workspace_id,m.owner_id,m.role,m.user_id
  from public.workspace_members m join public.profiles p on p.id=m.user_id and p.workspace_id=m.workspace_id
  where p.id=auth.uid() and m.status='active' and m.role=p.role
  limit 1
 )
 select jsonb_build_object('name',b.name,'logo',b.logo_url,'owner',me.owner_id,
  'manager',(select boss.name from public.workspace_hr_employees worker
   join public.workspace_hr_employees boss on boss.workspace_id=worker.workspace_id and boss.id=worker.manager_employee_id
   where worker.workspace_id=me.workspace_id and worker.user_id=me.user_id limit 1),
  'members',(select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id',m.user_id,'name',coalesce(nullif(m.name,''),nullif(p.full_name,''),'Team member'),
    'role',m.role,'email',case when me.role in ('admin','manager') or m.user_id=me.owner_id then m.email end
    )) order by m.name,m.user_id)
   from public.workspace_members m join public.profiles p on p.id=m.user_id and p.workspace_id=m.workspace_id and p.role=m.role
   where m.workspace_id=me.workspace_id and m.owner_id=me.owner_id and m.status='active'))
 from me left join public.business_profile b on b.workspace_id=me.workspace_id
$$;
revoke all on function public.workspace_peer_directory() from public,anon;
grant execute on function public.workspace_peer_directory() to authenticated;
commit;
