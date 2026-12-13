-- Part 2: staged warehouse transfers and batch-quality allocation guards.
begin;

alter table global.stock_transfers drop constraint if exists stock_transfers_status_check;
alter table global.stock_transfers drop constraint if exists global_stock_transfers_status_check;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='global_stock_transfers_status_check') then
    alter table global.stock_transfers add constraint global_stock_transfers_status_check
      check(status in ('draft','in_transit','partially_received','completed','cancelled')) not valid;
  end if;
end
$constraints$;
alter table global.stock_transfers validate constraint global_stock_transfers_status_check;

alter table global.stock_transfer_items
  add column if not exists dispatched_quantity numeric(18,4) not null default 0,
  add column if not exists received_quantity numeric(18,4) not null default 0,
  add column if not exists item_status text not null default 'draft';
update global.stock_transfer_items i
set dispatched_quantity=i.quantity,received_quantity=i.quantity,item_status='completed'
from global.stock_transfers t
where t.workspace_id=i.workspace_id and t.id=i.transfer_id
  and t.status='completed'
  and i.dispatched_quantity=0 and i.received_quantity=0;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='global_stock_transfer_items_progress_check') then
    alter table global.stock_transfer_items add constraint global_stock_transfer_items_progress_check
      check(dispatched_quantity>=0 and received_quantity>=0
        and received_quantity<=dispatched_quantity and dispatched_quantity<=quantity) not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='global_stock_transfer_items_status_check') then
    alter table global.stock_transfer_items add constraint global_stock_transfer_items_status_check
      check(item_status in ('draft','in_transit','partially_received','completed')) not valid;
  end if;
end
$constraints$;
alter table global.stock_transfer_items validate constraint global_stock_transfer_items_progress_check;
alter table global.stock_transfer_items validate constraint global_stock_transfer_items_status_check;

create table if not exists global.stock_transfer_in_transit (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references global.workspaces(id) on delete cascade,
  transfer_id uuid not null references global.stock_transfers(id) on delete cascade,
  product_id uuid not null references global.products(id) on delete restrict,
  batch_number text,
  unit_cost_minor bigint,
  manufactured_on date,
  expires_on date,
  supplier_reference text,
  quality_status text not null default 'released' check(quality_status in ('released','quarantined','recalled','quality_rejected')),
  quantity_dispatched numeric(18,4) not null check(quantity_dispatched>0),
  quantity_remaining numeric(18,4) not null check(quantity_remaining>=0 and quantity_remaining<=quantity_dispatched),
  check(expires_on is null or manufactured_on is null or expires_on>=manufactured_on),
  created_at timestamptz not null default now(),
  unique(id,workspace_id)
);
create index if not exists global_stock_transfer_in_transit_open_idx
  on global.stock_transfer_in_transit(workspace_id,transfer_id,product_id,created_at,id)
  where quantity_remaining>0;
alter table global.stock_transfer_in_transit enable row level security;
revoke all on global.stock_transfer_in_transit from public,anon,authenticated;
grant all on global.stock_transfer_in_transit to service_role;

create or replace function global.sync_completed_transfer_item_progress()
returns trigger language plpgsql security definer
set search_path=pg_catalog,global
as $function$
begin
  if exists(select 1 from global.stock_transfers t
    where t.workspace_id=new.workspace_id and t.id=new.transfer_id and t.status='completed') then
    new.dispatched_quantity:=new.quantity;
    new.received_quantity:=new.quantity;
    new.item_status:='completed';
  end if;
  return new;
end;
$function$;
revoke all on function global.sync_completed_transfer_item_progress() from public,anon,authenticated;
drop trigger if exists global_sync_completed_transfer_item_progress on global.stock_transfer_items;
create trigger global_sync_completed_transfer_item_progress
before insert on global.stock_transfer_items
for each row execute function global.sync_completed_transfer_item_progress();

create or replace function global.fill_transfer_movement_locations()
returns trigger language plpgsql security definer
set search_path=pg_catalog,global
as $function$
declare v_from uuid;v_to uuid;
begin
  if new.movement_type not in ('transfer_in','transfer_out') then return new; end if;
  if new.reference_type<>'stock_transfer' or new.reference_id is null then
    raise exception using errcode='23514',message='transfer_movement_reference_required';
  end if;
  select from_warehouse_id,to_warehouse_id into v_from,v_to
  from global.stock_transfers
  where workspace_id=new.workspace_id and id=new.reference_id;
  if not found then raise exception using errcode='23503',message='stock_transfer_not_found'; end if;
  new.source_warehouse_id:=coalesce(new.source_warehouse_id,v_from);
  new.destination_warehouse_id:=coalesce(new.destination_warehouse_id,v_to);
  if new.source_warehouse_id<>v_from or new.destination_warehouse_id<>v_to
     or (new.movement_type='transfer_out' and new.warehouse_id<>v_from)
     or (new.movement_type='transfer_in' and new.warehouse_id<>v_to) then
    raise exception using errcode='23514',message='transfer_movement_location_mismatch';
  end if;
  return new;
end;
$function$;
revoke all on function global.fill_transfer_movement_locations() from public,anon,authenticated;
drop trigger if exists global_fill_transfer_movement_locations on global.warehouse_stock_movements;
create trigger global_fill_transfer_movement_locations
before insert on global.warehouse_stock_movements
for each row execute function global.fill_transfer_movement_locations();

create or replace function global.guard_legacy_quality_hold_transfer()
returns trigger language plpgsql security definer
set search_path=pg_catalog,global
as $function$
begin
  if new.movement_type='transfer_out'
     and new.reference_type='stock_transfer'
     and current_setting('plivex.allow_quality_hold_transfer',true) is distinct from 'on'
     and exists(
       select 1 from global.inventory_batches b
       where b.workspace_id=new.workspace_id and b.warehouse_id=new.warehouse_id
         and b.product_id=new.product_id
         and b.quality_status<>'released'
     ) then
    raise exception using errcode='23514',message='transfer_contains_quality_held_batch_use_staged_transfer';
  end if;
  return new;
end;
$function$;
revoke all on function global.guard_legacy_quality_hold_transfer() from public,anon,authenticated;
drop trigger if exists global_guard_legacy_quality_hold_transfer on global.warehouse_stock_movements;
create trigger global_guard_legacy_quality_hold_transfer
before insert on global.warehouse_stock_movements
for each row execute function global.guard_legacy_quality_hold_transfer();

alter table global.inventory_batches
  add column if not exists quality_status text not null default 'released',
  add column if not exists supplier_reference text;
do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='global_inventory_batches_quality_status_check') then
    alter table global.inventory_batches add constraint global_inventory_batches_quality_status_check
      check(quality_status in ('released','quarantined','recalled','quality_rejected')) not valid;
  end if;
end
$constraints$;
alter table global.inventory_batches validate constraint global_inventory_batches_quality_status_check;

create or replace function global.guard_invoice_stock_allocation_batch_quality()
returns trigger language plpgsql security definer
set search_path=pg_catalog,global
as $function$
declare v_quality text;v_expiry date;
begin
  if new.batch_id is null then return new; end if;
  select quality_status,expires_on into v_quality,v_expiry
  from global.inventory_batches
  where id=new.batch_id and workspace_id=new.workspace_id
    and product_id=new.product_id and warehouse_id=new.warehouse_id;
  if not found then raise exception using errcode='23503',message='allocation_batch_mismatch'; end if;
  if v_quality<>'released' or (v_expiry is not null and v_expiry<current_date) then
    raise exception using errcode='23514',message='inventory_batch_not_allocatable_quality_or_expiry_hold';
  end if;
  return new;
end;
$function$;
revoke all on function global.guard_invoice_stock_allocation_batch_quality() from public,anon,authenticated;
drop trigger if exists invoice_stock_allocation_batch_quality on global.invoice_stock_allocations;
create trigger invoice_stock_allocation_batch_quality
before insert on global.invoice_stock_allocations
for each row execute function global.guard_invoice_stock_allocation_batch_quality();

create or replace function public.global_part4_create_stock_transfer(
 p_user_id uuid,p_workspace_id uuid,p_from uuid,p_to uuid,p_items jsonb,
 p_idempotency_key uuid,p_notes text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $function$
declare
 v_role text;v_transfer global.stock_transfers%rowtype;v_existing global.stock_transfers%rowtype;
 v_item jsonb;v_product uuid;v_qty numeric(18,4);v_fingerprint text;v_count integer:=0;
begin
 if p_user_id is null or p_workspace_id is null or p_from is null or p_to is null
    or p_from=p_to or p_idempotency_key is null or jsonb_typeof(p_items)<>'array'
    or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>200 then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
 where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 v_fingerprint:=md5(p_from::text||':'||p_to::text||':'||p_items::text||':'||coalesce(p_notes,''));
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':'||p_idempotency_key::text,0));
 select * into v_existing from global.stock_transfers
 where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
 if found then
   if v_existing.created_by<>p_user_id or v_existing.request_fingerprint<>v_fingerprint then
     return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   return jsonb_build_object('ok',true,'duplicate',true,'transfer_id',v_existing.id,'status',v_existing.status);
 end if;
 if not exists(select 1 from global.warehouses where workspace_id=p_workspace_id and id=p_from and is_active)
    or not exists(select 1 from global.warehouses where workspace_id=p_workspace_id and id=p_to and is_active) then
   return jsonb_build_object('ok',false,'reason','warehouse_not_found');
 end if;
 if (select count(*) from jsonb_array_elements(p_items))
    <> (select count(distinct value->>'product_id') from jsonb_array_elements(p_items)) then
   return jsonb_build_object('ok',false,'reason','duplicate_product_lines_not_supported');
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
   if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_item->>'quantity','') !~ '^\d+(\.\d{1,4})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_transfer_item');
   end if;
   v_product:=(v_item->>'product_id')::uuid;v_qty:=(v_item->>'quantity')::numeric;
   if v_qty<=0 or not exists(select 1 from global.products where workspace_id=p_workspace_id and id=v_product) then
     return jsonb_build_object('ok',false,'reason','invalid_transfer_item');
   end if;
 end loop;
 insert into global.stock_transfers(workspace_id,from_warehouse_id,to_warehouse_id,status,idempotency_key,request_fingerprint,notes,created_by)
 values(p_workspace_id,p_from,p_to,'draft',p_idempotency_key,v_fingerprint,nullif(btrim(p_notes),''),p_user_id)
 returning * into v_transfer;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_product:=(v_item->>'product_id')::uuid;v_qty:=(v_item->>'quantity')::numeric;
   insert into global.stock_transfer_items(workspace_id,transfer_id,product_id,quantity)
   values(p_workspace_id,v_transfer.id,v_product,v_qty);
   v_count:=v_count+1;
 end loop;
 return jsonb_build_object('ok',true,'duplicate',false,'transfer_id',v_transfer.id,'status','draft','item_count',v_count);
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','transfer_item_or_key_conflict');
end;
$function$;

create or replace function public.global_part4_dispatch_stock_transfer(
 p_user_id uuid,p_workspace_id uuid,p_transfer_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $function$
declare
 v_role text;v_transfer global.stock_transfers%rowtype;v_item record;
 v_balance numeric(18,4);v_remaining numeric(18,4);v_batch global.inventory_batches%rowtype;
 v_take numeric(18,4);v_count integer:=0;v_key uuid;
begin
 if p_user_id is null or p_workspace_id is null or p_transfer_id is null then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
 where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_transfer from global.stock_transfers
 where workspace_id=p_workspace_id and id=p_transfer_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','transfer_not_found'); end if;
 if v_transfer.status='in_transit' then return jsonb_build_object('ok',true,'duplicate',true,'status','in_transit'); end if;
 if v_transfer.status<>'draft' then return jsonb_build_object('ok',false,'reason','transfer_not_dispatchable'); end if;

 for v_item in select * from global.stock_transfer_items
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id order by id for update
 loop
   insert into global.warehouse_stock_levels(workspace_id,warehouse_id,product_id,quantity)
   values(p_workspace_id,v_transfer.from_warehouse_id,v_item.product_id,0) on conflict do nothing;
   select quantity into v_balance from global.warehouse_stock_levels
   where workspace_id=p_workspace_id and warehouse_id=v_transfer.from_warehouse_id
     and product_id=v_item.product_id for update;
   if v_balance<v_item.quantity then
     return jsonb_build_object('ok',false,'reason','insufficient_stock','product_id',v_item.product_id);
   end if;
 end loop;

 for v_item in select * from global.stock_transfer_items
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id order by id for update
 loop
   update global.warehouse_stock_levels set quantity=quantity-v_item.quantity,updated_at=now()
   where workspace_id=p_workspace_id and warehouse_id=v_transfer.from_warehouse_id
     and product_id=v_item.product_id;
   v_remaining:=v_item.quantity;
   for v_batch in
     select * from global.inventory_batches
     where workspace_id=p_workspace_id and warehouse_id=v_transfer.from_warehouse_id
       and product_id=v_item.product_id and quantity>0
     order by expires_on nulls last,created_at,id for update
   loop
     exit when v_remaining<=0;
     v_take:=least(v_batch.quantity,v_remaining);
     update global.inventory_batches set quantity=quantity-v_take where id=v_batch.id;
     insert into global.stock_transfer_in_transit(
       workspace_id,transfer_id,product_id,batch_number,unit_cost_minor,manufactured_on,expires_on,
       supplier_reference,quality_status,quantity_dispatched,quantity_remaining
     ) values(
       p_workspace_id,p_transfer_id,v_item.product_id,v_batch.batch_number,
       v_batch.unit_cost_minor,v_batch.manufactured_on,v_batch.expires_on,
       v_batch.supplier_reference,v_batch.quality_status,v_take,v_take
     );
     v_remaining:=v_remaining-v_take;
   end loop;
   if v_remaining>0 then
     insert into global.stock_transfer_in_transit(
       workspace_id,transfer_id,product_id,quantity_dispatched,quantity_remaining
     ) values(p_workspace_id,p_transfer_id,v_item.product_id,v_remaining,v_remaining);
   end if;
   perform set_config('plivex.allow_quality_hold_transfer','on',true);
   v_key:=gen_random_uuid();
   insert into global.warehouse_stock_movements(
     workspace_id,warehouse_id,product_id,movement_type,quantity_delta,reference_type,
     reference_id,idempotency_key,notes,created_by,source_warehouse_id,destination_warehouse_id,
     effective_at,posted_at,reason
   ) values(
     p_workspace_id,v_transfer.from_warehouse_id,v_item.product_id,'transfer_out',-v_item.quantity,
     'stock_transfer',p_transfer_id,v_key,v_transfer.notes,p_user_id,
     v_transfer.from_warehouse_id,v_transfer.to_warehouse_id,now(),now(),
     coalesce(v_transfer.notes,'Transfer dispatched to transit')
   );
   update global.stock_transfer_items set dispatched_quantity=quantity,item_status='in_transit'
   where workspace_id=p_workspace_id and id=v_item.id;
   v_count:=v_count+1;
 end loop;
 update global.stock_transfers set status='in_transit' where workspace_id=p_workspace_id and id=p_transfer_id;
 return jsonb_build_object('ok',true,'status','in_transit','dispatched_items',v_count);
end;
$function$;

create or replace function public.global_part4_receive_stock_transfer(
 p_user_id uuid,p_workspace_id uuid,p_transfer_id uuid,p_items jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $function$
declare
 v_role text;v_transfer global.stock_transfers%rowtype;v_item jsonb;v_product uuid;
 v_qty numeric(18,4);v_available numeric(18,4);v_remaining numeric(18,4);
 v_transit global.stock_transfer_in_transit%rowtype;v_take numeric(18,4);
 v_all_received boolean;v_any_received boolean;v_count integer:=0;v_key uuid;
begin
 if p_user_id is null or p_workspace_id is null or p_transfer_id is null
    or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>200 then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
 where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_transfer from global.stock_transfers
 where workspace_id=p_workspace_id and id=p_transfer_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','transfer_not_found'); end if;
 if v_transfer.status not in ('in_transit','partially_received') then
   return jsonb_build_object('ok',false,'reason','transfer_not_receivable');
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
   if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_item->>'quantity','') !~ '^\d+(\.\d{1,4})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_receive_item');
   end if;
   v_product:=(v_item->>'product_id')::uuid;v_qty:=(v_item->>'quantity')::numeric;
   if v_qty<=0 then return jsonb_build_object('ok',false,'reason','invalid_receive_item'); end if;
   select coalesce(sum(quantity_remaining),0) into v_available
   from global.stock_transfer_in_transit
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id and product_id=v_product;
   if v_qty>v_available then
     return jsonb_build_object('ok',false,'reason','received_quantity_exceeds_in_transit','product_id',v_product);
   end if;
 end loop;

 for v_item in select value from jsonb_array_elements(p_items) loop
   v_product:=(v_item->>'product_id')::uuid;v_remaining:=(v_item->>'quantity')::numeric;
   while v_remaining>0 loop
     select * into v_transit from global.stock_transfer_in_transit
     where workspace_id=p_workspace_id and transfer_id=p_transfer_id and product_id=v_product
       and quantity_remaining>0 order by created_at,id limit 1 for update;
     if not found then raise exception using errcode='23514',message='transfer_in_transit_projection_mismatch'; end if;
     v_take:=least(v_transit.quantity_remaining,v_remaining);
     update global.stock_transfer_in_transit set quantity_remaining=quantity_remaining-v_take where id=v_transit.id;
     insert into global.warehouse_stock_levels(workspace_id,warehouse_id,product_id,quantity)
     values(p_workspace_id,v_transfer.to_warehouse_id,v_product,v_take)
     on conflict(workspace_id,warehouse_id,product_id)
     do update set quantity=global.warehouse_stock_levels.quantity+excluded.quantity,updated_at=now();
     if v_transit.batch_number is not null then
       insert into global.inventory_batches(
         workspace_id,warehouse_id,product_id,batch_number,quantity,unit_cost_minor,
         manufactured_on,expires_on,supplier_reference,quality_status
       ) values(
         p_workspace_id,v_transfer.to_warehouse_id,v_product,v_transit.batch_number,
         v_take,coalesce(v_transit.unit_cost_minor,0),v_transit.manufactured_on,
         v_transit.expires_on,v_transit.supplier_reference,v_transit.quality_status
       )
       on conflict(workspace_id,warehouse_id,product_id,batch_number)
       do update set quantity=global.inventory_batches.quantity+excluded.quantity,
         quality_status=case
           when global.inventory_batches.quality_status='recalled' or excluded.quality_status='recalled' then 'recalled'
           when global.inventory_batches.quality_status='quality_rejected' or excluded.quality_status='quality_rejected' then 'quality_rejected'
           when global.inventory_batches.quality_status='quarantined' or excluded.quality_status='quarantined' then 'quarantined'
           else 'released' end;
     end if;
     v_key:=gen_random_uuid();
     insert into global.warehouse_stock_movements(
       workspace_id,warehouse_id,product_id,movement_type,quantity_delta,reference_type,
       reference_id,idempotency_key,notes,created_by,source_warehouse_id,destination_warehouse_id,
       effective_at,posted_at,reason
     ) values(
       p_workspace_id,v_transfer.to_warehouse_id,v_product,'transfer_in',v_take,
       'stock_transfer',p_transfer_id,v_key,v_transfer.notes,p_user_id,
       v_transfer.from_warehouse_id,v_transfer.to_warehouse_id,now(),now(),
       coalesce(v_transfer.notes,'Transfer received into destination warehouse')
     );
     v_remaining:=v_remaining-v_take;
   end loop;
   update global.stock_transfer_items
   set received_quantity=received_quantity+(v_item->>'quantity')::numeric,
       item_status=case
         when received_quantity+(v_item->>'quantity')::numeric>=dispatched_quantity then 'completed'
         else 'partially_received' end
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id and product_id=v_product;
   v_count:=v_count+1;
 end loop;

 select bool_and(received_quantity>=dispatched_quantity),
        bool_or(received_quantity>0)
 into v_all_received,v_any_received
 from global.stock_transfer_items
 where workspace_id=p_workspace_id and transfer_id=p_transfer_id;
 update global.stock_transfers
 set status=case when coalesce(v_all_received,false) then 'completed'
                 when coalesce(v_any_received,false) then 'partially_received'
                 else 'in_transit' end
 where workspace_id=p_workspace_id and id=p_transfer_id;
 return jsonb_build_object('ok',true,'status',case when coalesce(v_all_received,false) then 'completed'
   when coalesce(v_any_received,false) then 'partially_received' else 'in_transit' end,'received_items',v_count);
end;
$function$;

revoke all on function public.global_part4_create_stock_transfer(uuid,uuid,uuid,uuid,jsonb,uuid,text) from public,anon,authenticated;
revoke all on function public.global_part4_dispatch_stock_transfer(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.global_part4_receive_stock_transfer(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.global_part4_create_stock_transfer(uuid,uuid,uuid,uuid,jsonb,uuid,text) to service_role;
grant execute on function public.global_part4_dispatch_stock_transfer(uuid,uuid,uuid) to service_role;
grant execute on function public.global_part4_receive_stock_transfer(uuid,uuid,uuid,jsonb) to service_role;

commit;

      or coalesce(v_item->>'quantity','') !~ '^\d+(\.\d{1,4})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_transfer_item');
   end if;
   v_product:=(v_item->>'product_id')::uuid;v_qty:=(v_item->>'quantity')::numeric;
   if v_qty<=0 or not exists(select 1 from global.products where workspace_id=p_workspace_id and id=v_product) then
     return jsonb_build_object('ok',false,'reason','invalid_transfer_item');
   end if;
 end loop;
 insert into global.stock_transfers(workspace_id,from_warehouse_id,to_warehouse_id,status,idempotency_key,request_fingerprint,notes,created_by)
 values(p_workspace_id,p_from,p_to,'draft',p_idempotency_key,v_fingerprint,nullif(btrim(p_notes),''),p_user_id)
 returning * into v_transfer;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_product:=(v_item->>'product_id')::uuid;v_qty:=(v_item->>'quantity')::numeric;
   insert into global.stock_transfer_items(workspace_id,transfer_id,product_id,quantity)
   values(p_workspace_id,v_transfer.id,v_product,v_qty);
   v_count:=v_count+1;
 end loop;
 return jsonb_build_object('ok',true,'duplicate',false,'transfer_id',v_transfer.id,'status','draft','item_count',v_count);
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','transfer_item_or_key_conflict');
end;
$function$;

create or replace function public.global_part4_dispatch_stock_transfer(
 p_user_id uuid,p_workspace_id uuid,p_transfer_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $function$
declare
 v_role text;v_transfer global.stock_transfers%rowtype;v_item record;
 v_balance numeric(18,4);v_remaining numeric(18,4);v_batch global.inventory_batches%rowtype;
 v_take numeric(18,4);v_count integer:=0;v_key uuid;
begin
 if p_user_id is null or p_workspace_id is null or p_transfer_id is null then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
 where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_transfer from global.stock_transfers
 where workspace_id=p_workspace_id and id=p_transfer_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','transfer_not_found'); end if;
 if v_transfer.status='in_transit' then return jsonb_build_object('ok',true,'duplicate',true,'status','in_transit'); end if;
 if v_transfer.status<>'draft' then return jsonb_build_object('ok',false,'reason','transfer_not_dispatchable'); end if;

 for v_item in select * from global.stock_transfer_items
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id order by id for update
 loop
   insert into global.warehouse_stock_levels(workspace_id,warehouse_id,product_id,quantity)
   values(p_workspace_id,v_transfer.from_warehouse_id,v_item.product_id,0) on conflict do nothing;
   select quantity into v_balance from global.warehouse_stock_levels
   where workspace_id=p_workspace_id and warehouse_id=v_transfer.from_warehouse_id
     and product_id=v_item.product_id for update;
   if v_balance<v_item.quantity then
     return jsonb_build_object('ok',false,'reason','insufficient_stock','product_id',v_item.product_id);
   end if;
 end loop;

 for v_item in select * from global.stock_transfer_items
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id order by id for update
 loop
   update global.warehouse_stock_levels set quantity=quantity-v_item.quantity,updated_at=now()
   where workspace_id=p_workspace_id and warehouse_id=v_transfer.from_warehouse_id
     and product_id=v_item.product_id;
   v_remaining:=v_item.quantity;
   for v_batch in
     select * from global.inventory_batches
     where workspace_id=p_workspace_id and warehouse_id=v_transfer.from_warehouse_id
       and product_id=v_item.product_id and quantity>0
     order by expires_on nulls last,created_at,id for update
   loop
     exit when v_remaining<=0;
     v_take:=least(v_batch.quantity,v_remaining);
     update global.inventory_batches set quantity=quantity-v_take where id=v_batch.id;
     insert into global.stock_transfer_in_transit(
       workspace_id,transfer_id,product_id,batch_number,unit_cost_minor,manufactured_on,expires_on,
       supplier_reference,quality_status,quantity_dispatched,quantity_remaining
     ) values(
       p_workspace_id,p_transfer_id,v_item.product_id,v_batch.batch_number,
       v_batch.unit_cost_minor,v_batch.manufactured_on,v_batch.expires_on,
       v_batch.supplier_reference,v_batch.quality_status,v_take,v_take
     );
     v_remaining:=v_remaining-v_take;
   end loop;
   if v_remaining>0 then
     insert into global.stock_transfer_in_transit(
       workspace_id,transfer_id,product_id,quantity_dispatched,quantity_remaining
     ) values(p_workspace_id,p_transfer_id,v_item.product_id,v_remaining,v_remaining);
   end if;
   perform set_config('plivex.allow_quality_hold_transfer','on',true);
   v_key:=gen_random_uuid();
   insert into global.warehouse_stock_movements(
     workspace_id,warehouse_id,product_id,movement_type,quantity_delta,reference_type,
     reference_id,idempotency_key,notes,created_by,source_warehouse_id,destination_warehouse_id,
     effective_at,posted_at,reason
   ) values(
     p_workspace_id,v_transfer.from_warehouse_id,v_item.product_id,'transfer_out',-v_item.quantity,
     'stock_transfer',p_transfer_id,v_key,v_transfer.notes,p_user_id,
     v_transfer.from_warehouse_id,v_transfer.to_warehouse_id,now(),now(),
     coalesce(v_transfer.notes,'Transfer dispatched to transit')
   );
   update global.stock_transfer_items set dispatched_quantity=quantity,item_status='in_transit'
   where workspace_id=p_workspace_id and id=v_item.id;
   v_count:=v_count+1;
 end loop;
 update global.stock_transfers set status='in_transit' where workspace_id=p_workspace_id and id=p_transfer_id;
 return jsonb_build_object('ok',true,'status','in_transit','dispatched_items',v_count);
end;
$function$;

create or replace function public.global_part4_receive_stock_transfer(
 p_user_id uuid,p_workspace_id uuid,p_transfer_id uuid,p_items jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $function$
declare
 v_role text;v_transfer global.stock_transfers%rowtype;v_item jsonb;v_product uuid;
 v_qty numeric(18,4);v_available numeric(18,4);v_remaining numeric(18,4);
 v_transit global.stock_transfer_in_transit%rowtype;v_take numeric(18,4);
 v_all_received boolean;v_any_received boolean;v_count integer:=0;v_key uuid;
begin
 if p_user_id is null or p_workspace_id is null or p_transfer_id is null
    or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>200 then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
 where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_transfer from global.stock_transfers
 where workspace_id=p_workspace_id and id=p_transfer_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','transfer_not_found'); end if;
 if v_transfer.status not in ('in_transit','partially_received') then
   return jsonb_build_object('ok',false,'reason','transfer_not_receivable');
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
   if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_item->>'quantity','') !~ '^\d+(\.\d{1,4})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_receive_item');
   end if;
   v_product:=(v_item->>'product_id')::uuid;v_qty:=(v_item->>'quantity')::numeric;
   if v_qty<=0 then return jsonb_build_object('ok',false,'reason','invalid_receive_item'); end if;
   select coalesce(sum(quantity_remaining),0) into v_available
   from global.stock_transfer_in_transit
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id and product_id=v_product;
   if v_qty>v_available then
     return jsonb_build_object('ok',false,'reason','received_quantity_exceeds_in_transit','product_id',v_product);
   end if;
 end loop;

 for v_item in select value from jsonb_array_elements(p_items) loop
   v_product:=(v_item->>'product_id')::uuid;v_remaining:=(v_item->>'quantity')::numeric;
   while v_remaining>0 loop
     select * into v_transit from global.stock_transfer_in_transit
     where workspace_id=p_workspace_id and transfer_id=p_transfer_id and product_id=v_product
       and quantity_remaining>0 order by created_at,id limit 1 for update;
     if not found then raise exception using errcode='23514',message='transfer_in_transit_projection_mismatch'; end if;
     v_take:=least(v_transit.quantity_remaining,v_remaining);
     update global.stock_transfer_in_transit set quantity_remaining=quantity_remaining-v_take where id=v_transit.id;
     insert into global.warehouse_stock_levels(workspace_id,warehouse_id,product_id,quantity)
     values(p_workspace_id,v_transfer.to_warehouse_id,v_product,v_take)
     on conflict(workspace_id,warehouse_id,product_id)
     do update set quantity=global.warehouse_stock_levels.quantity+excluded.quantity,updated_at=now();
     if v_transit.batch_number is not null then
       insert into global.inventory_batches(
         workspace_id,warehouse_id,product_id,batch_number,quantity,unit_cost_minor,
         manufactured_on,expires_on,supplier_reference,quality_status
       ) values(
         p_workspace_id,v_transfer.to_warehouse_id,v_product,v_transit.batch_number,
         v_take,coalesce(v_transit.unit_cost_minor,0),v_transit.manufactured_on,
         v_transit.expires_on,v_transit.supplier_reference,v_transit.quality_status
       )
       on conflict(workspace_id,warehouse_id,product_id,batch_number)
       do update set quantity=global.inventory_batches.quantity+excluded.quantity,
         quality_status=case
           when global.inventory_batches.quality_status='recalled' or excluded.quality_status='recalled' then 'recalled'
           when global.inventory_batches.quality_status='quality_rejected' or excluded.quality_status='quality_rejected' then 'quality_rejected'
           when global.inventory_batches.quality_status='quarantined' or excluded.quality_status='quarantined' then 'quarantined'
           else 'released' end;
     end if;
     v_key:=gen_random_uuid();
     insert into global.warehouse_stock_movements(
       workspace_id,warehouse_id,product_id,movement_type,quantity_delta,reference_type,
       reference_id,idempotency_key,notes,created_by,source_warehouse_id,destination_warehouse_id,
       effective_at,posted_at,reason
     ) values(
       p_workspace_id,v_transfer.to_warehouse_id,v_product,'transfer_in',v_take,
       'stock_transfer',p_transfer_id,v_key,v_transfer.notes,p_user_id,
       v_transfer.from_warehouse_id,v_transfer.to_warehouse_id,now(),now(),
       coalesce(v_transfer.notes,'Transfer received into destination warehouse')
     );
     v_remaining:=v_remaining-v_take;
   end loop;
   update global.stock_transfer_items
   set received_quantity=received_quantity+(v_item->>'quantity')::numeric,
       item_status=case
         when received_quantity+(v_item->>'quantity')::numeric>=dispatched_quantity then 'completed'
         else 'partially_received' end
   where workspace_id=p_workspace_id and transfer_id=p_transfer_id and product_id=v_product;
   v_count:=v_count+1;
 end loop;

 select bool_and(received_quantity>=dispatched_quantity),
        bool_or(received_quantity>0)
 into v_all_received,v_any_received
 from global.stock_transfer_items
 where workspace_id=p_workspace_id and transfer_id=p_transfer_id;
 update global.stock_transfers
 set status=case when coalesce(v_all_received,false) then 'completed'
                 when coalesce(v_any_received,false) then 'partially_received'
                 else 'in_transit' end
 where workspace_id=p_workspace_id and id=p_transfer_id;
 return jsonb_build_object('ok',true,'status',case when coalesce(v_all_received,false) then 'completed'
   when coalesce(v_any_received,false) then 'partially_received' else 'in_transit' end,'received_items',v_count);
end;
$function$;

revoke all on function public.global_part4_create_stock_transfer(uuid,uuid,uuid,uuid,jsonb,uuid,text) from public,anon,authenticated;
revoke all on function public.global_part4_dispatch_stock_transfer(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.global_part4_receive_stock_transfer(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.global_part4_create_stock_transfer(uuid,uuid,uuid,uuid,jsonb,uuid,text) to service_role;
grant execute on function public.global_part4_dispatch_stock_transfer(uuid,uuid,uuid) to service_role;
grant execute on function public.global_part4_receive_stock_transfer(uuid,uuid,uuid,jsonb) to service_role;

commit;
