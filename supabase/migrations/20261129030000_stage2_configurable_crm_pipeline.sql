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
  created_by uuid default auth.uid(),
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

create or replace function public.main_workspace_manage_crm_stage(
  p_workspace_id text,
  p_stage_id uuid default null,
  p_name text default null,
  p_position integer default null,
  p_is_won boolean default false,
  p_is_lost boolean default false,
  p_is_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_role app_role;
  v_stage public.workspace_crm_stages%rowtype;
  v_old_name text;
  v_count integer;
  v_target integer;
begin
  if v_user is null then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  select role into v_role from public.workspace_members
    where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
  if v_role is null or v_role not in ('admin','manager') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 48
    or coalesce(p_is_won,false) and coalesce(p_is_lost,false) then
    return jsonb_build_object('ok',false,'reason','invalid_stage');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':crm-stages',0));
  if p_stage_id is null then
    select coalesce(max(position)+1,0) into v_target from public.workspace_crm_stages
      where workspace_id=p_workspace_id;
    insert into public.workspace_crm_stages(workspace_id,name,position,is_won,is_lost,is_active,created_by)
      values(p_workspace_id,btrim(p_name),v_target,coalesce(p_is_won,false),coalesce(p_is_lost,false),coalesce(p_is_active,true),v_user)
      returning * into v_stage;
    return jsonb_build_object('ok',true,'stage_id',v_stage.id);
  end if;

  select * into v_stage from public.workspace_crm_stages
    where workspace_id=p_workspace_id and id=p_stage_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','stage_not_found'); end if;
  v_old_name:=v_stage.name;

  if not coalesce(p_is_active,true) and v_stage.is_active then
    if exists(select 1 from public.leads where workspace_id=p_workspace_id and stage=v_stage.name) then
      return jsonb_build_object('ok',false,'reason','stage_has_leads');
    end if;
    select count(*) into v_count from public.workspace_crm_stages
      where workspace_id=p_workspace_id and is_active and id<>p_stage_id;
    if v_count=0 then return jsonb_build_object('ok',false,'reason','last_active_stage'); end if;
  end if;

  if (coalesce(p_is_won,false) and exists(select 1 from public.workspace_crm_stages
      where workspace_id=p_workspace_id and is_active and is_won and id<>p_stage_id))
    or (coalesce(p_is_lost,false) and exists(select 1 from public.workspace_crm_stages
      where workspace_id=p_workspace_id and is_active and is_lost and id<>p_stage_id)) then
    return jsonb_build_object('ok',false,'reason','terminal_stage_exists');
  end if;

  update public.workspace_crm_stages
    set name=btrim(p_name),is_won=coalesce(p_is_won,false),is_lost=coalesce(p_is_lost,false),
        is_active=coalesce(p_is_active,true),updated_at=now()
    where id=p_stage_id and workspace_id=p_workspace_id;
  if v_old_name is distinct from btrim(p_name) then
    update public.leads set stage=btrim(p_name),updated_at=now()
      where workspace_id=p_workspace_id and stage=v_old_name;
  end if;

  if p_position is not null then
    select greatest(0,least(p_position,count(*)-1)) into v_target
      from public.workspace_crm_stages where workspace_id=p_workspace_id and is_active;
    with ordered as (
      select id,row_number() over(order by
        case when id=p_stage_id then v_target else position end,
        case when id=p_stage_id then 0 else 1 end,position,name
      )-1 as next_position
      from public.workspace_crm_stages
      where workspace_id=p_workspace_id and is_active
    )
    update public.workspace_crm_stages s set position=o.next_position,updated_at=now()
      from ordered o where s.id=o.id and s.workspace_id=p_workspace_id;
  end if;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'crm.stage_updated','crm_stage',p_stage_id::text,
      jsonb_build_object('old_name',v_old_name,'name',btrim(p_name),'position',p_position,
        'is_won',p_is_won,'is_lost',p_is_lost,'is_active',p_is_active));
  return jsonb_build_object('ok',true,'stage_id',p_stage_id);
exception
  when unique_violation then return jsonb_build_object('ok',false,'reason','stage_name_or_terminal_conflict');
end;
$function$;

revoke all on function public.main_workspace_manage_crm_stage(text,uuid,text,integer,boolean,boolean,boolean) from public,anon;
grant execute on function public.main_workspace_manage_crm_stage(text,uuid,text,integer,boolean,boolean,boolean) to authenticated;

commit;
