begin;

alter table public.stock
  add column if not exists reserved_quantity numeric(18,4) not null default 0;
alter table public.stock
  add column if not exists available_quantity numeric(18,4)
  generated always as (quantity-reserved_quantity) stored;
alter table public.stock
  drop constraint if exists stock_reserved_quantity_check;
alter table public.stock
  add constraint stock_reserved_quantity_check
  check(reserved_quantity>=0 and reserved_quantity<=quantity);

create table if not exists public.stock_reservations(
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null,
 warehouse_id uuid not null,
 stock_id uuid not null,
 reference_type text not null check(reference_type in ('sales_order','manual')),
 reference_id uuid not null,
 quantity numeric(18,4) not null check(quantity>0),
 fulfilled_quantity numeric(18,4) not null default 0 check(fulfilled_quantity>=0),
 released_quantity numeric(18,4) not null default 0 check(released_quantity>=0),
 status text not null default 'active' check(status in ('active','partially_fulfilled','fulfilled','released')),
 idempotency_key uuid not null,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,id),
 unique(workspace_id,idempotency_key),
 foreign key(workspace_id,warehouse_id) references public.warehouses(workspace_id,id) on delete restrict,
 foreign key(workspace_id,stock_id) references public.stock(workspace_id,id) on delete restrict,
 check(fulfilled_quantity+released_quantity<=quantity)
);
create index if not exists stock_reservations_workspace_status_idx
 on public.stock_reservations(workspace_id,status,created_at desc);
create index if not exists stock_reservations_workspace_stock_idx
 on public.stock_reservations(workspace_id,stock_id,status);

create table if not exists public.stock_reservation_events(
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null,
 reservation_id uuid not null,
 action text not null check(action in ('reserved','fulfilled','released')),
 quantity numeric(18,4) not null check(quantity>0),
 idempotency_key uuid not null,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(workspace_id,idempotency_key),
 foreign key(workspace_id,reservation_id) references public.stock_reservations(workspace_id,id) on delete restrict
);
create index if not exists stock_reservation_events_reservation_idx
 on public.stock_reservation_events(workspace_id,reservation_id,created_at);

alter table public.stock_reservations enable row level security;
alter table public.stock_reservation_events enable row level security;
drop policy if exists stock_reservations_read on public.stock_reservations;
create policy stock_reservations_read on public.stock_reservations for select to authenticated
 using(has_ws_role(workspace_id,ARRAY['admin'::app_role,'manager'::app_role,'accountant'::app_role]));
drop policy if exists stock_reservation_events_read on public.stock_reservation_events;
create policy stock_reservation_events_read on public.stock_reservation_events for select to authenticated
 using(has_ws_role(workspace_id,ARRAY['admin'::app_role,'manager'::app_role,'accountant'::app_role]));
revoke all on public.stock_reservations,public.stock_reservation_events from public,anon,authenticated;
grant select on public.stock_reservations,public.stock_reservation_events to authenticated;

create or replace function public.main_workspace_guard_stock_reservation_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
 if tg_op<>'INSERT' then raise exception using errcode='55000',message='stock_reservation_events_are_immutable';end if;
 return new;
end;
$function$;
revoke all on function public.main_workspace_guard_stock_reservation_event() from public,anon,authenticated;
drop trigger if exists stock_reservation_events_immutable on public.stock_reservation_events;
create trigger stock_reservation_events_immutable before update or delete on public.stock_reservation_events
for each row execute function public.main_workspace_guard_stock_reservation_event();

create or replace function public.india_part4_reserve_stock(
 p_stock_id uuid,p_quantity numeric,p_reference_type text,p_reference_id uuid,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_workspace text;v_user uuid:=auth.uid();v_stock public.stock%rowtype;v_existing public.stock_reservations%rowtype;v_reservation public.stock_reservations%rowtype;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated');end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_stock_id is null or p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4)
  or p_reference_type not in ('sales_order','manual') or p_reference_id is null or p_idempotency_key is null then
  return jsonb_build_object('ok',false,'reason','invalid_reservation');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v_workspace||':stock-reserve:'||p_idempotency_key::text,0));
 select * into v_existing from public.stock_reservations where workspace_id=v_workspace and idempotency_key=p_idempotency_key;
 if found then
  if v_existing.stock_id<>p_stock_id or v_existing.quantity<>p_quantity or v_existing.reference_type<>p_reference_type or v_existing.reference_id<>p_reference_id then
   return jsonb_build_object('ok',false,'reason','idempotency_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'reservation_id',v_existing.id,'status',v_existing.status);
 end if;
 select * into v_stock from public.stock where workspace_id=v_workspace and id=p_stock_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found');end if;
 if p_quantity>v_stock.quantity-v_stock.reserved_quantity then
  return jsonb_build_object('ok',false,'reason','insufficient_available_stock','on_hand',v_stock.quantity,
   'reserved',v_stock.reserved_quantity,'available',v_stock.quantity-v_stock.reserved_quantity);
 end if;
 insert into public.stock_reservations(workspace_id,warehouse_id,stock_id,reference_type,reference_id,quantity,idempotency_key,created_by)
 values(v_workspace,v_stock.warehouse_id,p_stock_id,p_reference_type,p_reference_id,p_quantity,p_idempotency_key,v_user)
 returning * into v_reservation;
 update public.stock set reserved_quantity=reserved_quantity+p_quantity where workspace_id=v_workspace and id=p_stock_id;
 insert into public.stock_reservation_events(workspace_id,reservation_id,action,quantity,idempotency_key,created_by)
 values(v_workspace,v_reservation.id,'reserved',p_quantity,p_idempotency_key,v_user);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(v_workspace,v_user,'inventory.stock_reserved','stock_reservation',v_reservation.id::text,
  jsonb_build_object('stock_id',p_stock_id,'quantity',p_quantity,'reference_type',p_reference_type,'reference_id',p_reference_id));
 return jsonb_build_object('ok',true,'reservation_id',v_reservation.id,'status','active','available',v_stock.quantity-v_stock.reserved_quantity-p_quantity);
end;
$function$;

create or replace function public.india_part4_fulfill_stock_reservation(
 p_reservation_id uuid,p_quantity numeric,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_workspace text;v_user uuid:=auth.uid();v_reservation public.stock_reservations%rowtype;v_stock public.stock%rowtype;
 v_remaining numeric;v_new_fulfilled numeric;v_status text;v_existing public.stock_reservation_events%rowtype;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated');end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden');end if;
 if p_reservation_id is null or p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4) or p_idempotency_key is null then
  return jsonb_build_object('ok',false,'reason','invalid_fulfillment');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v_workspace||':stock-reservation-action:'||p_idempotency_key::text,0));
 select * into v_existing from public.stock_reservation_events where workspace_id=v_workspace and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'action',v_existing.action,'quantity',v_existing.quantity);end if;
 select * into v_reservation from public.stock_reservations where workspace_id=v_workspace and id=p_reservation_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','reservation_not_found');end if;
 v_remaining:=v_reservation.quantity-v_reservation.fulfilled_quantity-v_reservation.released_quantity;
 if p_quantity>v_remaining then return jsonb_build_object('ok',false,'reason','fulfillment_exceeds_reserved','remaining',v_remaining);end if;
 select * into v_stock from public.stock where workspace_id=v_workspace and id=v_reservation.stock_id for update;
 if not found or v_stock.quantity<p_quantity or v_stock.reserved_quantity<p_quantity then return jsonb_build_object('ok',false,'reason','reserved_stock_integrity_error');end if;
 v_new_fulfilled:=v_reservation.fulfilled_quantity+p_quantity;
 v_status:=case when v_new_fulfilled+v_reservation.released_quantity=v_reservation.quantity then
   case when v_reservation.released_quantity>0 then 'partially_fulfilled' else 'fulfilled' end
  when v_new_fulfilled>0 then 'partially_fulfilled' else 'active' end;
 update public.stock set quantity=quantity-p_quantity,reserved_quantity=reserved_quantity-p_quantity
  where workspace_id=v_workspace and id=v_stock.id;
 update public.stock_reservations set fulfilled_quantity=v_new_fulfilled,status=v_status,updated_at=now()
  where workspace_id=v_workspace and id=v_reservation.id;
 insert into public.stock_movements(workspace_id,warehouse_id,stock_id,movement_type,quantity_delta,reference_type,reference_id,idempotency_key,notes,created_by)
 values(v_workspace,v_reservation.warehouse_id,v_reservation.stock_id,'sale',-p_quantity,'stock_reservation',v_reservation.id,p_idempotency_key,'Reserved stock fulfilled',v_user);
 insert into public.stock_reservation_events(workspace_id,reservation_id,action,quantity,idempotency_key,created_by)
 values(v_workspace,v_reservation.id,'fulfilled',p_quantity,p_idempotency_key,v_user);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(v_workspace,v_user,'inventory.stock_reservation_fulfilled','stock_reservation',v_reservation.id::text,jsonb_build_object('quantity',p_quantity,'status',v_status));
 return jsonb_build_object('ok',true,'status',v_status,'fulfilled_quantity',v_new_fulfilled,'remaining',v_remaining-p_quantity);
end;
$function$;

create or replace function public.india_part4_release_stock_reservation(
 p_reservation_id uuid,p_quantity numeric,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_workspace text;v_user uuid:=auth.uid();v_reservation public.stock_reservations%rowtype;v_stock public.stock%rowtype;
 v_remaining numeric;v_release numeric;v_new_released numeric;v_status text;v_existing public.stock_reservation_events%rowtype;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated');end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden');end if;
 if p_reservation_id is null or (p_quantity is not null and (p_quantity<=0 or p_quantity<>round(p_quantity,4))) or p_idempotency_key is null then
  return jsonb_build_object('ok',false,'reason','invalid_release');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v_workspace||':stock-reservation-action:'||p_idempotency_key::text,0));
 select * into v_existing from public.stock_reservation_events where workspace_id=v_workspace and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'action',v_existing.action,'quantity',v_existing.quantity);end if;
 select * into v_reservation from public.stock_reservations where workspace_id=v_workspace and id=p_reservation_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','reservation_not_found');end if;
 v_remaining:=v_reservation.quantity-v_reservation.fulfilled_quantity-v_reservation.released_quantity;
 v_release:=coalesce(p_quantity,v_remaining);
 if v_release<=0 or v_release>v_remaining then return jsonb_build_object('ok',false,'reason','release_exceeds_reserved','remaining',v_remaining);end if;
 select * into v_stock from public.stock where workspace_id=v_workspace and id=v_reservation.stock_id for update;
 if not found or v_stock.reserved_quantity<v_release then return jsonb_build_object('ok',false,'reason','reserved_stock_integrity_error');end if;
 v_new_released:=v_reservation.released_quantity+v_release;
 v_status:=case when v_reservation.fulfilled_quantity+v_new_released=v_reservation.quantity then
   case when v_reservation.fulfilled_quantity>0 then 'partially_fulfilled' else 'released' end
  when v_reservation.fulfilled_quantity>0 then 'partially_fulfilled' else 'active' end;
 update public.stock set reserved_quantity=reserved_quantity-v_release where workspace_id=v_workspace and id=v_stock.id;
 update public.stock_reservations set released_quantity=v_new_released,status=v_status,updated_at=now()
  where workspace_id=v_workspace and id=v_reservation.id;
 insert into public.stock_reservation_events(workspace_id,reservation_id,action,quantity,idempotency_key,created_by)
 values(v_workspace,v_reservation.id,'released',v_release,p_idempotency_key,v_user);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(v_workspace,v_user,'inventory.stock_reservation_released','stock_reservation',v_reservation.id::text,jsonb_build_object('quantity',v_release,'status',v_status));
 return jsonb_build_object('ok',true,'status',v_status,'released_quantity',v_new_released,'remaining',v_remaining-v_release);
end;
$function$;

revoke all on function public.india_part4_reserve_stock(uuid,numeric,text,uuid,uuid),
 public.india_part4_fulfill_stock_reservation(uuid,numeric,uuid),
 public.india_part4_release_stock_reservation(uuid,numeric,uuid) from public,anon;
grant execute on function public.india_part4_reserve_stock(uuid,numeric,text,uuid,uuid),
 public.india_part4_fulfill_stock_reservation(uuid,numeric,uuid),
 public.india_part4_release_stock_reservation(uuid,numeric,uuid) to authenticated;

commit;
