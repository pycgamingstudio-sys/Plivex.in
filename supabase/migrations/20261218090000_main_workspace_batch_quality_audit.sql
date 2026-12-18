-- Part 4: auditable Main Workspace batch quality and expiry controls.
begin;

create unique index if not exists inventory_batch_controls_workspace_id_uidx
  on public.inventory_batch_controls(workspace_id,id);

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='inventory_batch_controls_workspace_stock_fk'
    and conrelid='public.inventory_batch_controls'::regclass) then
    alter table public.inventory_batch_controls
      add constraint inventory_batch_controls_workspace_stock_fk
      foreign key(workspace_id,stock_id) references public.stock(workspace_id,id)
      on delete restrict not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='inventory_batch_controls_workspace_warehouse_fk'
    and conrelid='public.inventory_batch_controls'::regclass) then
    alter table public.inventory_batch_controls
      add constraint inventory_batch_controls_workspace_warehouse_fk
      foreign key(workspace_id,warehouse_id) references public.warehouses(workspace_id,id)
      on delete restrict not valid;
  end if;
end
$constraints$;

create table if not exists public.inventory_batch_control_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  stock_id uuid not null,
  warehouse_id uuid not null,
  batch_number text not null,
  from_status text,
  to_status text not null check(to_status in ('released','quarantined','recalled','quality_rejected')),
  reason text not null check(length(btrim(reason)) between 3 and 500),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists inventory_batch_control_events_batch_idx
  on public.inventory_batch_control_events(workspace_id,stock_id,warehouse_id,batch_number,created_at desc);
alter table public.inventory_batch_control_events enable row level security;
revoke all on public.inventory_batch_control_events from public,anon,authenticated;
grant all on public.inventory_batch_control_events to service_role;
drop policy if exists inventory_batch_control_events_deny_client on public.inventory_batch_control_events;
create policy inventory_batch_control_events_deny_client
  on public.inventory_batch_control_events for all to anon,authenticated using(false) with check(false);

create or replace function public.prevent_inventory_batch_event_mutation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  raise exception using errcode='42501',message='batch_quality_events_are_immutable';
end;
$function$;
revoke all on function public.prevent_inventory_batch_event_mutation() from public,anon,authenticated;
drop trigger if exists inventory_batch_quality_event_immutable on public.inventory_batch_control_events;
create trigger inventory_batch_quality_event_immutable
before update or delete on public.inventory_batch_control_events
for each row execute function public.prevent_inventory_batch_event_mutation();

create or replace function public.main_workspace_list_batch_quality(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_rows jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,
    array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'batch_id',b.id,'stock_id',b.stock_id,'stock_name',s.name,'sku',s.sku,
    'warehouse_id',b.warehouse_id,'warehouse_name',w.name,'batch_number',b.batch_number,
    'quantity',b.quantity,'expires_on',b.expires_on,
    'quality_status',coalesce(c.quality_status,'released'),
    'quality_note',c.quality_note,'control_id',c.id,
    'events',coalesce((
      select jsonb_agg(jsonb_build_object('from_status',e.from_status,'to_status',e.to_status,
        'reason',e.reason,'created_at',e.created_at) order by e.created_at desc)
      from (select * from public.inventory_batch_control_events x
        where x.workspace_id=b.workspace_id and x.stock_id=b.stock_id
          and x.warehouse_id=b.warehouse_id and x.batch_number=b.batch_number
        order by x.created_at desc limit 5) e
    ),'[]'::jsonb)
  ) order by (b.expires_on is null),b.expires_on,b.created_at desc),'[]'::jsonb)
  into v_rows
  from public.inventory_batches b
  join public.stock s on s.workspace_id=b.workspace_id and s.id=b.stock_id
  join public.warehouses w on w.workspace_id=b.workspace_id and w.id=b.warehouse_id
  left join public.inventory_batch_controls c
    on c.workspace_id=b.workspace_id and c.stock_id=b.stock_id
    and c.warehouse_id=b.warehouse_id and c.batch_number=b.batch_number
  where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'batches',v_rows);
end;
$function$;

create or replace function public.main_workspace_set_batch_quality(
  p_workspace_id text,p_batch_id uuid,p_quality_status text,p_reason text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_role_ok boolean;
  v_batch public.inventory_batches%rowtype;
  v_old_status text;
  v_control_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,
    array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_quality_status is null or p_quality_status not in ('released','quarantined','recalled','quality_rejected')
     or nullif(btrim(p_reason),'') is null or length(btrim(p_reason))<3 then
    return jsonb_build_object('ok',false,'reason','invalid_quality_update');
  end if;
  v_role_ok:=public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]);
  if not v_role_ok and p_quality_status<>'quarantined' then
    return jsonb_build_object('ok',false,'reason','manager_approval_required');
  end if;
  select * into v_batch from public.inventory_batches
    where workspace_id=p_workspace_id and id=p_batch_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','batch_not_found'); end if;
  if p_quality_status='released' and v_batch.expires_on is not null and v_batch.expires_on<current_date then
    return jsonb_build_object('ok',false,'reason','expired_batch_cannot_be_released');
  end if;
  select quality_status,id into v_old_status,v_control_id
    from public.inventory_batch_controls
    where workspace_id=p_workspace_id and stock_id=v_batch.stock_id
      and warehouse_id=v_batch.warehouse_id and batch_number=v_batch.batch_number
    for update;
  if v_old_status is not distinct from p_quality_status and v_control_id is not null then
    return jsonb_build_object('ok',true,'duplicate',true,'quality_status',v_old_status);
  end if;
  insert into public.inventory_batch_controls(
    workspace_id,stock_id,warehouse_id,batch_number,expires_on,quality_status,quality_note,created_by,updated_at
  ) values (
    p_workspace_id,v_batch.stock_id,v_batch.warehouse_id,v_batch.batch_number,
    v_batch.expires_on,p_quality_status,left(btrim(p_reason),500),v_user,now()
  )
  on conflict(workspace_id,stock_id,warehouse_id,batch_number) do update set
    expires_on=excluded.expires_on,quality_status=excluded.quality_status,
    quality_note=excluded.quality_note,created_by=excluded.created_by,updated_at=now()
  returning id into v_control_id;
  insert into public.inventory_batch_control_events(
    workspace_id,stock_id,warehouse_id,batch_number,from_status,to_status,reason,actor_id
  ) values (
    p_workspace_id,v_batch.stock_id,v_batch.warehouse_id,v_batch.batch_number,
    v_old_status,p_quality_status,left(btrim(p_reason),500),v_user
  );
  return jsonb_build_object('ok',true,'duplicate',false,'quality_status',p_quality_status,'control_id',v_control_id);
end;
$function$;

revoke all on function public.main_workspace_list_batch_quality(text) from public,anon;
revoke all on function public.main_workspace_set_batch_quality(text,uuid,text,text) from public,anon;
grant execute on function public.main_workspace_list_batch_quality(text) to authenticated;
grant execute on function public.main_workspace_set_batch_quality(text,uuid,text,text) to authenticated;

commit;
