-- Buy & Stock Part 5: Main Workspace warehouse bins, putaway, bin transfers and dispatch.
-- Reuses existing stock movement and reservation ledgers; no duplicate reservation system.
begin;

create unique index if not exists stock_workspace_warehouse_id_uidx
  on public.stock(workspace_id,warehouse_id,id);

create table if not exists public.warehouse_bins (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  warehouse_id uuid not null,
  code text not null check(length(btrim(code)) between 1 and 40),
  name text not null check(length(btrim(name)) between 1 and 120),
  bin_type text not null default 'storage'
    check(bin_type in ('receiving','storage','dispatch','quarantine')),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,warehouse_id,id),
  unique(workspace_id,warehouse_id,code),
  foreign key(workspace_id,warehouse_id)
    references public.warehouses(workspace_id,id) on delete restrict
);
create index if not exists warehouse_bins_active_idx
  on public.warehouse_bins(workspace_id,warehouse_id,is_active,code);

create table if not exists public.inventory_bin_balances (
  workspace_id text not null,
  warehouse_id uuid not null,
  bin_id uuid not null,
  stock_id uuid not null,
  quantity numeric(20,6) not null default 0 check(quantity>=0),
  updated_at timestamptz not null default now(),
  primary key(workspace_id,bin_id,stock_id),
  foreign key(workspace_id,warehouse_id,bin_id)
    references public.warehouse_bins(workspace_id,warehouse_id,id) on delete restrict,
  foreign key(workspace_id,warehouse_id,stock_id)
    references public.stock(workspace_id,warehouse_id,id) on delete restrict
);
create index if not exists inventory_bin_balances_stock_idx
  on public.inventory_bin_balances(workspace_id,warehouse_id,stock_id);

create table if not exists public.inventory_bin_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  warehouse_id uuid not null,
  stock_id uuid not null,
  movement_type text not null check(movement_type in ('putaway','bin_transfer','dispatch')),
  from_bin_id uuid,
  to_bin_id uuid,
  quantity numeric(20,6) not null check(quantity>0),
  reason text not null check(length(btrim(reason)) between 3 and 500),
  source_document_type text,
  source_document_id text,
  idempotency_key uuid not null,
  request_fingerprint text not null,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(workspace_id,idempotency_key),
  foreign key(workspace_id,warehouse_id,stock_id)
    references public.stock(workspace_id,warehouse_id,id) on delete restrict,
  foreign key(workspace_id,warehouse_id,from_bin_id)
    references public.warehouse_bins(workspace_id,warehouse_id,id) on delete restrict,
  foreign key(workspace_id,warehouse_id,to_bin_id)
    references public.warehouse_bins(workspace_id,warehouse_id,id) on delete restrict,
  check((movement_type='putaway' and from_bin_id is null and to_bin_id is not null)
     or (movement_type='bin_transfer' and from_bin_id is not null and to_bin_id is not null and from_bin_id<>to_bin_id)
     or (movement_type='dispatch' and from_bin_id is not null and to_bin_id is null))
);
create index if not exists inventory_bin_movements_timeline_idx
  on public.inventory_bin_movements(workspace_id,warehouse_id,stock_id,created_at desc);
alter table public.warehouse_bins enable row level security;
alter table public.inventory_bin_balances enable row level security;
alter table public.inventory_bin_movements enable row level security;
revoke all on public.warehouse_bins,public.inventory_bin_balances,public.inventory_bin_movements from public,anon,authenticated;
grant all on public.warehouse_bins,public.inventory_bin_balances,public.inventory_bin_movements to service_role;
drop policy if exists warehouse_bins_deny_client on public.warehouse_bins;
create policy warehouse_bins_deny_client on public.warehouse_bins for all to anon,authenticated using(false) with check(false);
drop policy if exists inventory_bin_balances_deny_client on public.inventory_bin_balances;
create policy inventory_bin_balances_deny_client on public.inventory_bin_balances for all to anon,authenticated using(false) with check(false);
drop policy if exists inventory_bin_movements_deny_client on public.inventory_bin_movements;
create policy inventory_bin_movements_deny_client on public.inventory_bin_movements for all to anon,authenticated using(false) with check(false);

create or replace function public.prevent_inventory_bin_movement_mutation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  raise exception using errcode='42501',message='inventory_bin_movements_are_immutable';
end;
$function$;
revoke all on function public.prevent_inventory_bin_movement_mutation() from public,anon,authenticated;
drop trigger if exists inventory_bin_movements_immutable on public.inventory_bin_movements;
create trigger inventory_bin_movements_immutable
before update or delete on public.inventory_bin_movements
for each row execute function public.prevent_inventory_bin_movement_mutation();

create or replace function public.main_workspace_list_warehouse_logistics(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_bins jsonb;v_reservations jsonb;v_moves jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,
    array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',b.id,'warehouse_id',b.warehouse_id,'warehouse_name',w.name,
    'code',b.code,'name',b.name,'bin_type',b.bin_type,'is_active',b.is_active,
    'balances',coalesce((select jsonb_agg(jsonb_build_object(
      'stock_id',s.id,'stock_name',s.name,'sku',s.sku,'unit',s.unit,'quantity',bb.quantity
    ) order by s.name) from public.inventory_bin_balances bb
      join public.stock s on s.workspace_id=bb.workspace_id and s.id=bb.stock_id
      where bb.workspace_id=b.workspace_id and bb.bin_id=b.id and bb.quantity>0),'[]'::jsonb)
  ) order by w.name,b.code),'[]'::jsonb)
  into v_bins from public.warehouse_bins b
  join public.warehouses w on w.workspace_id=b.workspace_id and w.id=b.warehouse_id
  where b.workspace_id=p_workspace_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'stock_id',r.stock_id,'stock_name',s.name,'warehouse_id',r.warehouse_id,
    'source_document_type',r.source_document_type,'source_document_id',r.source_document_id,
    'quantity',r.quantity,'fulfilled_quantity',r.fulfilled_quantity,
    'remaining_quantity',greatest(r.quantity-r.fulfilled_quantity,0),
    'status',r.status,'expires_at',r.expires_at,'created_at',r.created_at
  ) order by r.created_at desc),'[]'::jsonb)
  into v_reservations
  from public.inventory_stock_reservations r
  join public.stock s on s.workspace_id=r.workspace_id and s.id=r.stock_id
  where r.workspace_id=p_workspace_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'warehouse_id',m.warehouse_id,'stock_id',m.stock_id,'stock_name',s.name,
    'movement_type',m.movement_type,'from_bin',fb.code,'to_bin',tb.code,
    'quantity',m.quantity,'reason',m.reason,'source_document_type',m.source_document_type,
    'source_document_id',m.source_document_id,'created_at',m.created_at
  ) order by m.created_at desc),'[]'::jsonb)
  into v_moves from (
    select * from public.inventory_bin_movements
    where workspace_id=p_workspace_id order by created_at desc limit 100
  ) m
  join public.stock s on s.workspace_id=m.workspace_id and s.id=m.stock_id
  left join public.warehouse_bins fb on fb.workspace_id=m.workspace_id and fb.id=m.from_bin_id
  left join public.warehouse_bins tb on tb.workspace_id=m.workspace_id and tb.id=m.to_bin_id;
  return jsonb_build_object('ok',true,'bins',v_bins,'reservations',v_reservations,'movements',v_moves);
end;
$function$;

create or replace function public.main_workspace_create_warehouse_bin(
  p_workspace_id text,p_warehouse_id uuid,p_code text,p_name text,p_bin_type text default 'storage'
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_warehouse_id is null or nullif(btrim(p_code),'') is null or length(p_code)>40
    or nullif(btrim(p_name),'') is null or length(p_name)>120
    or p_bin_type is null or p_bin_type not in ('receiving','storage','dispatch','quarantine') then
    return jsonb_build_object('ok',false,'reason','invalid_bin');
  end if;
  if not exists(select 1 from public.warehouses where workspace_id=p_workspace_id and id=p_warehouse_id and is_active) then
    return jsonb_build_object('ok',false,'reason','warehouse_not_found');
  end if;
  insert into public.warehouse_bins(workspace_id,warehouse_id,code,name,bin_type,created_by)
  values(p_workspace_id,p_warehouse_id,upper(btrim(p_code)),btrim(p_name),p_bin_type,v_user)
  returning id into v_id;
  return jsonb_build_object('ok',true,'bin_id',v_id);
exception when unique_violation then
  return jsonb_build_object('ok',false,'reason','bin_code_exists');
end;
$function$;

create or replace function public.main_workspace_putaway_to_bin(
  p_workspace_id text,p_stock_id uuid,p_bin_id uuid,p_quantity numeric,
  p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_stock public.stock%rowtype;v_bin public.warehouse_bins%rowtype;
  v_allocated numeric(20,6);v_existing public.inventory_bin_movements%rowtype;
  v_fingerprint text;v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,
    array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_quantity is null or p_quantity<=0 or p_quantity>1000000000000
    or nullif(btrim(p_reason),'') is null or length(p_reason)>500 or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_putaway');
  end if;
  v_fingerprint:=md5(jsonb_build_object('stock_id',p_stock_id,'bin_id',p_bin_id,'quantity',p_quantity,'reason',btrim(p_reason))::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':bin:'||p_idempotency_key::text,0));
  select * into v_existing from public.inventory_bin_movements where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
    return jsonb_build_object('ok',true,'duplicate',true,'movement_id',v_existing.id);
  end if;
  select * into v_stock from public.stock where workspace_id=p_workspace_id and id=p_stock_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
  select * into v_bin from public.warehouse_bins where workspace_id=p_workspace_id and id=p_bin_id and is_active for update;
  if not found or v_bin.warehouse_id<>v_stock.warehouse_id then return jsonb_build_object('ok',false,'reason','bin_not_found_for_stock_warehouse'); end if;
  select coalesce(sum(quantity),0) into v_allocated from public.inventory_bin_balances
    where workspace_id=p_workspace_id and stock_id=p_stock_id;
  if v_stock.quantity-v_allocated<p_quantity then
    return jsonb_build_object('ok',false,'reason','insufficient_unallocated_stock','on_hand',v_stock.quantity,'allocated',v_allocated);
  end if;
  insert into public.inventory_bin_balances(workspace_id,warehouse_id,bin_id,stock_id,quantity)
  values(p_workspace_id,v_stock.warehouse_id,v_bin.id,p_stock_id,p_quantity)
  on conflict(workspace_id,bin_id,stock_id) do update set quantity=public.inventory_bin_balances.quantity+excluded.quantity,updated_at=now();
  insert into public.inventory_bin_movements(workspace_id,warehouse_id,stock_id,movement_type,to_bin_id,quantity,reason,idempotency_key,request_fingerprint,actor_id)
  values(p_workspace_id,v_stock.warehouse_id,p_stock_id,'putaway',v_bin.id,p_quantity,btrim(p_reason),p_idempotency_key,v_fingerprint,v_user)
  returning id into v_id;
  return jsonb_build_object('ok',true,'duplicate',false,'movement_id',v_id);
end;
$function$;

create or replace function public.main_workspace_move_between_bins(
  p_workspace_id text,p_stock_id uuid,p_from_bin_id uuid,p_to_bin_id uuid,
  p_quantity numeric,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_stock public.stock%rowtype;v_from public.warehouse_bins%rowtype;v_to public.warehouse_bins%rowtype;
  v_balance numeric(20,6);v_existing public.inventory_bin_movements%rowtype;v_fingerprint text;v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,
    array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_from_bin_id is null or p_to_bin_id is null or p_from_bin_id=p_to_bin_id
    or p_quantity is null or p_quantity<=0 or nullif(btrim(p_reason),'') is null
    or length(p_reason)>500 or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_bin_transfer');
  end if;
  v_fingerprint:=md5(jsonb_build_object('stock_id',p_stock_id,'from_bin_id',p_from_bin_id,'to_bin_id',p_to_bin_id,'quantity',p_quantity,'reason',btrim(p_reason))::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':bin:'||p_idempotency_key::text,0));
  select * into v_existing from public.inventory_bin_movements where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
    return jsonb_build_object('ok',true,'duplicate',true,'movement_id',v_existing.id);
  end if;
  select * into v_stock from public.stock where workspace_id=p_workspace_id and id=p_stock_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
  perform 1 from public.warehouse_bins where workspace_id=p_workspace_id and id in (p_from_bin_id,p_to_bin_id) order by id for update;
  select * into v_from from public.warehouse_bins where workspace_id=p_workspace_id and id=p_from_bin_id and is_active;
  select * into v_to from public.warehouse_bins where workspace_id=p_workspace_id and id=p_to_bin_id and is_active;
  if v_from.id is null or v_to.id is null or v_from.warehouse_id<>v_stock.warehouse_id or v_to.warehouse_id<>v_stock.warehouse_id then
    return jsonb_build_object('ok',false,'reason','bins_must_be_active_in_same_warehouse');
  end if;
  if v_from.bin_type='quarantine' and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','manager_approval_required_for_quarantine_release');
  end if;
  select quantity into v_balance from public.inventory_bin_balances
    where workspace_id=p_workspace_id and bin_id=p_from_bin_id and stock_id=p_stock_id for update;
  if coalesce(v_balance,0)<p_quantity then return jsonb_build_object('ok',false,'reason','insufficient_bin_quantity'); end if;
  update public.inventory_bin_balances set quantity=quantity-p_quantity,updated_at=now()
    where workspace_id=p_workspace_id and bin_id=p_from_bin_id and stock_id=p_stock_id;
  insert into public.inventory_bin_balances(workspace_id,warehouse_id,bin_id,stock_id,quantity)
    values(p_workspace_id,v_stock.warehouse_id,p_to_bin_id,p_stock_id,p_quantity)
    on conflict(workspace_id,bin_id,stock_id) do update set quantity=public.inventory_bin_balances.quantity+excluded.quantity,updated_at=now();
  insert into public.inventory_bin_movements(workspace_id,warehouse_id,stock_id,movement_type,from_bin_id,to_bin_id,quantity,reason,idempotency_key,request_fingerprint,actor_id)
  values(p_workspace_id,v_stock.warehouse_id,p_stock_id,'bin_transfer',p_from_bin_id,p_to_bin_id,p_quantity,btrim(p_reason),p_idempotency_key,v_fingerprint,v_user)
  returning id into v_id;
  return jsonb_build_object('ok',true,'duplicate',false,'movement_id',v_id);
end;
$function$;

create or replace function public.main_workspace_dispatch_from_bin(
  p_workspace_id text,p_stock_id uuid,p_bin_id uuid,p_quantity numeric,
  p_reason text,p_source_document_type text,p_source_document_id text,
  p_reservation_id uuid,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_stock public.stock%rowtype;v_bin public.warehouse_bins%rowtype;
  v_balance numeric(20,6);v_reserved numeric(20,6);v_res public.inventory_stock_reservations%rowtype;
  v_existing public.inventory_bin_movements%rowtype;v_fingerprint text;v_post jsonb;v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,
    array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_quantity is null or p_quantity<=0 or nullif(btrim(p_reason),'') is null or length(p_reason)>500
    or nullif(btrim(p_source_document_type),'') is null or nullif(btrim(p_source_document_id),'') is null
    or p_idempotency_key is null then return jsonb_build_object('ok',false,'reason','invalid_dispatch'); end if;
  v_fingerprint:=md5(jsonb_build_object('stock_id',p_stock_id,'bin_id',p_bin_id,'quantity',p_quantity,'reason',btrim(p_reason),'source_type',p_source_document_type,'source_id',p_source_document_id,'reservation_id',p_reservation_id)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':bin:'||p_idempotency_key::text,0));
  select * into v_existing from public.inventory_bin_movements where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
    return jsonb_build_object('ok',true,'duplicate',true,'movement_id',v_existing.id);
  end if;
  select * into v_stock from public.stock where workspace_id=p_workspace_id and id=p_stock_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
  select * into v_bin from public.warehouse_bins where workspace_id=p_workspace_id and id=p_bin_id and is_active for update;
  if not found or v_bin.warehouse_id<>v_stock.warehouse_id then return jsonb_build_object('ok',false,'reason','bin_not_found_for_stock_warehouse'); end if;
  if v_bin.bin_type='quarantine' then return jsonb_build_object('ok',false,'reason','quarantine_bin_cannot_dispatch'); end if;
  select quantity into v_balance from public.inventory_bin_balances
    where workspace_id=p_workspace_id and bin_id=p_bin_id and stock_id=p_stock_id for update;
  if coalesce(v_balance,0)<p_quantity then return jsonb_build_object('ok',false,'reason','insufficient_bin_quantity'); end if;
  if p_reservation_id is not null then
    select * into v_res from public.inventory_stock_reservations
      where workspace_id=p_workspace_id and id=p_reservation_id for update;
    if not found or v_res.stock_id<>p_stock_id or v_res.warehouse_id<>v_stock.warehouse_id or v_res.status<>'reserved'
      or v_res.source_document_type<>p_source_document_type or v_res.source_document_id<>btrim(p_source_document_id)
      or (v_res.expires_at is not null and v_res.expires_at<=now())
      or v_res.quantity-v_res.fulfilled_quantity<p_quantity then
      return jsonb_build_object('ok',false,'reason','reservation_not_available_for_dispatch');
    end if;
    v_post:=public.main_workspace_fulfill_stock_reservation(p_workspace_id,p_reservation_id,p_quantity,btrim(p_reason),p_idempotency_key);
  else
    select coalesce(sum(quantity-fulfilled_quantity),0) into v_reserved
      from public.inventory_stock_reservations
      where workspace_id=p_workspace_id and stock_id=p_stock_id and status='reserved'
        and (expires_at is null or expires_at>now());
    if v_stock.quantity-v_reserved<p_quantity then return jsonb_build_object('ok',false,'reason','stock_reserved_for_other_documents'); end if;
    v_post:=public.main_workspace_post_inventory_movement(p_workspace_id,p_stock_id,'sales_dispatch',-p_quantity,btrim(p_reason),p_source_document_type,btrim(p_source_document_id),now(),p_idempotency_key);
  end if;
  if coalesce((v_post->>'ok')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason',coalesce(v_post->>'reason','stock_dispatch_failed'));
  end if;
  update public.inventory_bin_balances set quantity=quantity-p_quantity,updated_at=now()
    where workspace_id=p_workspace_id and bin_id=p_bin_id and stock_id=p_stock_id;
  insert into public.inventory_bin_movements(workspace_id,warehouse_id,stock_id,movement_type,from_bin_id,quantity,reason,source_document_type,source_document_id,idempotency_key,request_fingerprint,actor_id)
  values(p_workspace_id,v_stock.warehouse_id,p_stock_id,'dispatch',p_bin_id,p_quantity,btrim(p_reason),p_source_document_type,btrim(p_source_document_id),p_idempotency_key,v_fingerprint,v_user)
  returning id into v_id;
  return jsonb_build_object('ok',true,'duplicate',false,'movement_id',v_id,'stock_movement_id',v_post->>'movement_id');
end;
$function$;

revoke all on function public.main_workspace_list_warehouse_logistics(text) from public,anon;
revoke all on function public.main_workspace_create_warehouse_bin(text,uuid,text,text,text) from public,anon;
revoke all on function public.main_workspace_putaway_to_bin(text,uuid,uuid,numeric,text,uuid) from public,anon;
revoke all on function public.main_workspace_move_between_bins(text,uuid,uuid,uuid,numeric,text,uuid) from public,anon;
revoke all on function public.main_workspace_dispatch_from_bin(text,uuid,uuid,numeric,text,text,text,uuid,uuid) from public,anon;
grant execute on function public.main_workspace_list_warehouse_logistics(text) to authenticated;
grant execute on function public.main_workspace_create_warehouse_bin(text,uuid,text,text,text) to authenticated;
grant execute on function public.main_workspace_putaway_to_bin(text,uuid,uuid,numeric,text,uuid) to authenticated;
grant execute on function public.main_workspace_move_between_bins(text,uuid,uuid,uuid,numeric,text,uuid) to authenticated;
grant execute on function public.main_workspace_dispatch_from_bin(text,uuid,uuid,numeric,text,text,text,uuid,uuid) to authenticated;

commit;
