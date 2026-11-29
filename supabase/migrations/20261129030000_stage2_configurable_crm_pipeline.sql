-- Stage 2: configurable Main Workspace CRM pipeline stages.
begin;

create table if not exists public.workspace_crm_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  name text not null check (length(btrim(name)) between 1 and 48),
  position integer not null default 0 check (position >= 0),
  is_won boolean not null default false,
  is_lost boolean not null default false,
  is_active boolean not null default true,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_crm_stages_terminal_check check (not (is_won and is_lost))
);

create unique index if not exists workspace_crm_stages_workspace_name_uidx
  on public.workspace_crm_stages (workspace_id, lower(name));
create unique index if not exists workspace_crm_stages_single_won_uidx
  on public.workspace_crm_stages (workspace_id) where is_won and is_active;
create unique index if not exists workspace_crm_stages_single_lost_uidx
  on public.workspace_crm_stages (workspace_id) where is_lost and is_active;
create index if not exists workspace_crm_stages_order_idx
  on public.workspace_crm_stages (workspace_id, position, name) where is_active;

alter table public.workspace_crm_stages enable row level security;

drop policy if exists workspace_crm_stages_member_read on public.workspace_crm_stages;
create policy workspace_crm_stages_member_read on public.workspace_crm_stages
  for select to authenticated
  using (public.has_ws_role(workspace_id, array['admin'::app_role,'manager'::app_role,'employee'::app_role,'accountant'::app_role]));

drop policy if exists workspace_crm_stages_admin_insert on public.workspace_crm_stages;
create policy workspace_crm_stages_admin_insert on public.workspace_crm_stages
  for insert to authenticated
  with check (public.has_ws_role(workspace_id, array['admin'::app_role,'manager'::app_role]) and created_by = auth.uid());

drop policy if exists workspace_crm_stages_admin_update on public.workspace_crm_stages;
create policy workspace_crm_stages_admin_update on public.workspace_crm_stages
  for update to authenticated
  using (public.has_ws_role(workspace_id, array['admin'::app_role,'manager'::app_role]))
  with check (public.has_ws_role(workspace_id, array['admin'::app_role,'manager'::app_role]));

drop policy if exists workspace_crm_stages_admin_delete on public.workspace_crm_stages;
create policy workspace_crm_stages_admin_delete on public.workspace_crm_stages
  for delete to authenticated
  using (public.has_ws_role(workspace_id, array['admin'::app_role,'manager'::app_role]));

insert into public.workspace_crm_stages (workspace_id, name, position, is_won, is_lost)
select w.workspace_id, s.name, s.position, s.is_won, s.is_lost
from (select distinct workspace_id from public.leads) w
cross join (values
  ('New Lead',0,false,false),
  ('Qualified',1,false,false),
  ('Proposal',2,false,false),
  ('Negotiation',3,false,false),
  ('Won',4,true,false),
  ('Lost',5,false,true)
) as s(name,position,is_won,is_lost)
on conflict (workspace_id, (lower(name))) do nothing;

create or replace function public.main_workspace_list_crm_stages(p_workspace_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare v_user uuid := auth.uid();
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,
    array['admin'::app_role,'manager'::app_role,'employee'::app_role,'accountant'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  return jsonb_build_object(
    'ok',true,
    'stages',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',id,'name',name,'position',position,
        'is_won',is_won,'is_lost',is_lost,'is_active',is_active
      ) order by position,name)
      from public.workspace_crm_stages
      where workspace_id=p_workspace_id and is_active
    ),'[]'::jsonb)
  );
end;
$function$;

revoke all on function public.main_workspace_list_crm_stages(text) from public, anon;
grant execute on function public.main_workspace_list_crm_stages(text) to authenticated;

commit;
