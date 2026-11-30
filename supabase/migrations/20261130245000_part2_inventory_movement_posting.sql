-- Part 2: controlled stock movement posting and partial reservation fulfilment.
begin;

alter table public.inventory_stock_movements
  add column if not exists request_fingerprint text;
alter table public.inventory_stock_reservations
  add column if not exists fulfilled_quantity numeric(20,6) not null default 0;
do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='inventory_stock_reservations_fulfilled_quantity_check') then
    alter table public.inventory_stock_reservations add constraint inventory_stock_reservations_fulfilled_quantity_check
      check(fulfilled_quantity>=0 and fulfilled_quantity<=quantity);
  end if;
end
$constraints$;

create or replace view public.inventory_stock_available
with (security_invoker=true)
as
select h.workspace_id,h.stock_id,h.warehouse_id,h.on_hand_quantity,
       coalesce(r.reserved_quantity,0)::numeric(20,6) reserved_quantity,
       (h.on_hand_quantity-coalesce(r.reserved_quantity,0))::numeric(20,6) available_quantity,
       h.unit,h.last_movement_posted_at
from public.inventory_stock_on_hand h
left join (
  select workspace_id,stock_id,warehouse_id,
         sum(quantity-fulfilled_quantity)::numeric(20,6) reserved_quantity
  from public.inventory_stock_reservations
  where status='reserved' and (expires_at is null or expires_at>now())
  group by workspace_id,stock_id,warehouse_id
) r using(workspace_id,stock_id,warehouse_id);
revoke all on public.inventory_stock_available from public,anon,authenticated;
grant select on public.inventory_stock_available to service_role;

create or replace function public.capture_main_workspace_stock_movement()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_delta numeric(20,6);
  v_type text;
  v_reason text;
  v_source_type text;
  v_source_id text;
  v_key uuid;
  v_fingerprint text;
  v_effective_at timestamptz;
begin
  if tg_op='INSERT' then
    v_delta:=new.quantity;
    v_type:='opening_balance';
    v_reason:='Opening balance captured from stock record';
    v_source_type:='stock_record';
    v_source_id:=new.id::text;
  else
    v_delta:=new.quantity-old.quantity;
    if v_delta=0 then return new; end if;
    v_type:=nullif(current_setting('plivex.inventory_movement_type',true),'');
    if coalesce(v_type,'') not in (
      'purchase_receipt','sales_dispatch','customer_return','supplier_return',
      'production_consumption','production_output','adjustment','write_off','stock_count_adjustment'
    ) then v_type:='adjustment'; end if;
    v_reason:=coalesce(nullif(btrim(current_setting('plivex.inventory_reason',true)),''),'Stock quantity changed through an existing workflow');
    v_source_type:=nullif(current_setting('plivex.inventory_source_type',true),'');
    v_source_id:=nullif(current_setting('plivex.inventory_source_id',true),'');
    v_fingerprint:=nullif(current_setting('plivex.inventory_request_fingerprint',true),'');
    begin
      v_key:=nullif(current_setting('plivex.inventory_idempotency_key',true),'')::uuid;
    exception when others then v_key:=null;
    end;
    begin
      v_effective_at:=coalesce(nullif(current_setting('plivex.inventory_effective_at',true),'' )::timestamptz,now());
    exception when others then
      raise exception using errcode='22007',message='invalid_inventory_effective_at';
    end;
  end if;
  if v_delta=0 then return new; end if;
  insert into public.inventory_stock_movements(
    workspace_id,stock_id,warehouse_id,movement_type,quantity_delta,unit,
    source_document_type,source_document_id,effective_at,posted_at,actor_id,
    reason,idempotency_key,request_fingerprint,metadata
  ) values(
    new.workspace_id,new.id,new.warehouse_id,v_type,v_delta,new.unit,
    v_source_type,v_source_id,coalesce(v_effective_at,now()),now(),auth.uid(),
    v_reason,v_key,v_fingerprint,
    jsonb_build_object('capture','stock_quantity_trigger','legacy_projection',true)
  );
  return new;
end;
$function$;
revoke all on function public.capture_main_workspace_stock_movement() from public,anon,authenticated;

create or replace function public.main_workspace_reserve_stock(
  p_workspace_id text,p_stock_id uuid,p_quantity numeric,
  p_source_document_type text,p_source_document_id text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_stock public.stock%rowtype;
  v_existing public.inventory_stock_reservations%rowtype;
  v_reserved numeric(20,6);v_fingerprint text;v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_quantity is null or p_quantity<=0 or p_quantity>1000000000000
     or nullif(btrim(p_source_document_type),'') is null
     or nullif(btrim(p_source_document_id),'') is null or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_reservation');
  end if;
  v_fingerprint:=md5(jsonb_build_object('stock_id',p_stock_id,'quantity',p_quantity,
    'source_type',p_source_document_type,'source_id',p_source_document_id)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.inventory_stock_reservations
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
    return jsonb_build_object('ok',true,'reservation_id',v_existing.id,'duplicate',true,'status',v_existing.status);
  end if;
  select * into v_stock from public.stock where workspace_id=p_workspace_id and id=p_stock_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
  select coalesce(sum(r.quantity-r.fulfilled_quantity),0) into v_reserved
  from public.inventory_stock_reservations r
  where r.workspace_id=p_workspace_id and r.stock_id=p_stock_id
    and r.status='reserved' and (r.expires_at is null or r.expires_at>now());
  if v_stock.quantity-v_reserved<p_quantity then
    return jsonb_build_object('ok',false,'reason','insufficient_available_stock',
      'on_hand',v_stock.quantity,'reserved',v_reserved,'available',greatest(v_stock.quantity-v_reserved,0));
  end if;
  insert into public.inventory_stock_reservations(
    workspace_id,stock_id,warehouse_id,source_document_type,source_document_id,
    quantity,idempotency_key,request_fingerprint,created_by
  ) values(
    p_workspace_id,p_stock_id,v_stock.warehouse_id,btrim(p_source_document_type),
    btrim(p_source_document_id),p_quantity,p_idempotency_key,v_fingerprint,v_user
  ) returning id into v_id;
  return jsonb_build_object('ok',true,'reservation_id',v_id,'duplicate',false,'status','reserved');
end;
$function$;
revoke all on function public.main_workspace_reserve_stock(text,uuid,numeric,text,text,uuid) from public,anon;
grant execute on function public.main_workspace_reserve_stock(text,uuid,numeric,text,text,uuid) to authenticated;

create or replace function public.main_workspace_post_inventory_movement(
  p_workspace_id text,p_stock_id uuid,p_movement_type text,p_quantity_delta numeric,
  p_reason text,p_source_document_type text,p_source_document_id text,
  p_effective_at timestamptz,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_stock public.stock%rowtype;
  v_fingerprint text;v_existing public.inventory_stock_movements%rowtype;
  v_movement_id uuid;v_new_quantity numeric(20,6);
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_movement_type is null or p_movement_type not in (
    'purchase_receipt','sales_dispatch','customer_return','supplier_return',
    'production_consumption','production_output','adjustment','write_off','stock_count_adjustment'
  ) or p_quantity_delta is null or p_quantity_delta=0
    or nullif(btrim(p_reason),'') is null or length(p_reason)>500
    or p_idempotency_key is null or p_effective_at is null then
    return jsonb_build_object('ok',false,'reason','invalid_inventory_movement');
  end if;
  if (p_movement_type in ('purchase_receipt','customer_return','production_output') and p_quantity_delta<0)
     or (p_movement_type in ('sales_dispatch','supplier_return','production_consumption','write_off') and p_quantity_delta>0) then
    return jsonb_build_object('ok',false,'reason','movement_quantity_direction_invalid');
  end if;
  v_fingerprint:=md5(jsonb_build_object(
    'stock_id',p_stock_id,'type',p_movement_type,'quantity_delta',p_quantity_delta,
    'reason',btrim(p_reason),'source_type',p_source_document_type,
    'source_id',p_source_document_id,'effective_at',p_effective_at
  )::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.inventory_stock_movements
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'movement_id',v_existing.id);
  end if;
  select * into v_stock from public.stock
  where workspace_id=p_workspace_id and id=p_stock_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
  perform set_config('plivex.inventory_movement_type',p_movement_type,true);
  perform set_config('plivex.inventory_reason',btrim(p_reason),true);
  perform set_config('plivex.inventory_source_type',coalesce(p_source_document_type,''),true);
  perform set_config('plivex.inventory_source_id',coalesce(p_source_document_id,''),true);
  perform set_config('plivex.inventory_idempotency_key',p_idempotency_key::text,true);
  perform set_config('plivex.inventory_request_fingerprint',v_fingerprint,true);
  perform set_config('plivex.inventory_effective_at',p_effective_at::text,true);
  update public.stock set quantity=quantity+p_quantity_delta,updated_at=now()
  where workspace_id=p_workspace_id and id=p_stock_id
  returning quantity into v_new_quantity;
  select id into v_movement_id from public.inventory_stock_movements
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if v_movement_id is null then raise exception using errcode='55000',message='inventory_movement_capture_missing'; end if;
  return jsonb_build_object('ok',true,'duplicate',false,'movement_id',v_movement_id,
    'on_hand_quantity',v_new_quantity);
end;
$function$;

create or replace function public.main_workspace_fulfill_stock_reservation(
  p_workspace_id text,p_reservation_id uuid,p_quantity numeric,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_res public.inventory_stock_reservations%rowtype;
  v_stock public.stock%rowtype;v_fingerprint text;v_existing public.inventory_stock_movements%rowtype;
  v_remaining numeric(20,6);v_new_quantity numeric(20,6);v_movement_id uuid;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_quantity is null or p_quantity<=0 or nullif(btrim(p_reason),'') is null
     or length(p_reason)>500 or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_reservation_fulfilment');
  end if;
  v_fingerprint:=md5(jsonb_build_object('reservation_id',p_reservation_id,'quantity',p_quantity,'reason',btrim(p_reason))::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.inventory_stock_movements
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
    return jsonb_build_object('ok',true,'duplicate',true,'movement_id',v_existing.id);
  end if;
  select * into v_res from public.inventory_stock_reservations
  where workspace_id=p_workspace_id and id=p_reservation_id for update;
  if not found or v_res.status<>'reserved' then return jsonb_build_object('ok',false,'reason','active_reservation_not_found'); end if;
  v_remaining:=v_res.quantity-v_res.fulfilled_quantity;
  if p_quantity>v_remaining then return jsonb_build_object('ok',false,'reason','fulfilment_exceeds_reserved_quantity'); end if;
  select * into v_stock from public.stock
  where workspace_id=p_workspace_id and id=v_res.stock_id for update;
  if not found or v_stock.quantity<p_quantity then return jsonb_build_object('ok',false,'reason','insufficient_on_hand_stock'); end if;
  perform set_config('plivex.inventory_movement_type','sales_dispatch',true);
  perform set_config('plivex.inventory_reason',btrim(p_reason),true);
  perform set_config('plivex.inventory_source_type',v_res.source_document_type,true);
  perform set_config('plivex.inventory_source_id',v_res.source_document_id,true);
  perform set_config('plivex.inventory_idempotency_key',p_idempotency_key::text,true);
  perform set_config('plivex.inventory_request_fingerprint',v_fingerprint,true);
  perform set_config('plivex.inventory_effective_at',now()::text,true);
  update public.stock set quantity=quantity-p_quantity,updated_at=now()
  where workspace_id=p_workspace_id and id=v_res.stock_id
  returning quantity into v_new_quantity;
  update public.inventory_stock_reservations
  set fulfilled_quantity=fulfilled_quantity+p_quantity,
      status=case when fulfilled_quantity+p_quantity>=quantity then 'fulfilled' else 'reserved' end
  where workspace_id=p_workspace_id and id=p_reservation_id;
  select id into v_movement_id from public.inventory_stock_movements
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if v_movement_id is null then raise exception using errcode='55000',message='inventory_movement_capture_missing'; end if;
  return jsonb_build_object('ok',true,'duplicate',false,'movement_id',v_movement_id,
    'remaining_reserved_quantity',greatest(v_remaining-p_quantity,0),'on_hand_quantity',v_new_quantity);
end;
$function$;

revoke all on function public.main_workspace_post_inventory_movement(text,uuid,text,numeric,text,text,text,timestamptz,uuid) from public,anon;
revoke all on function public.main_workspace_fulfill_stock_reservation(text,uuid,numeric,text,uuid) from public,anon;
grant execute on function public.main_workspace_post_inventory_movement(text,uuid,text,numeric,text,text,text,timestamptz,uuid) to authenticated;
grant execute on function public.main_workspace_fulfill_stock_reservation(text,uuid,numeric,text,uuid) to authenticated;

commit;
