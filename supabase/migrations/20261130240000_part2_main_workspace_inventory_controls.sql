-- Part 2: Main Workspace stock ledger, reservations, stock counts and batch quality controls.
-- The legacy stock.quantity field remains the operational projection during migration.
-- Every insert/quantity change is captured as an immutable movement so the ledger can
-- be reconciled and promoted as the canonical projection without losing legacy writes.
begin;

-- Repair only legacy stock workspaces whose owner profile and invoice currency are unambiguous.
-- The new settings row is deliberately marked for owner review; Business OS tasks stay disabled.
with orphan_workspaces as (
  select distinct s.workspace_id
  from public.stock s
  left join public.workspace_settings ws on ws.workspace_id=s.workspace_id
  where ws.workspace_id is null
), owner_profile as (
  select o.workspace_id,
         min(wm.owner_id::text)::uuid as created_by,
         min(p.country_code) as country_code,
         min(p.locale_code) as locale_code
  from orphan_workspaces o
  join public.workspace_members wm on wm.workspace_id=o.workspace_id
  join public.profiles p on p.id=wm.owner_id
  group by o.workspace_id
  having count(distinct wm.owner_id)=1
     and count(distinct p.country_code)=1
     and count(distinct p.locale_code)=1
), invoice_currency as (
  select o.workspace_id,min(i.currency) as currency_code
  from orphan_workspaces o
  join public.invoices i on i.workspace_id=o.workspace_id
  group by o.workspace_id
  having count(distinct i.currency)=1
)
insert into public.workspace_settings (
  workspace_id,country_code,locale_code,currency_code,created_by,
  optional_features,migration_status,onboarding_version,legacy_review_required,
  business_os_tasks_enabled,task_invoice_followups
)
select o.workspace_id,op.country_code,op.locale_code,ic.currency_code,op.created_by,
       array['stock']::text[],'review_required',0,true,false,false
from orphan_workspaces o
join owner_profile op using(workspace_id)
join invoice_currency ic using(workspace_id)
on conflict (workspace_id) do nothing;

do $repair$
begin
  if exists (
    select 1
    from public.stock s
    left join public.workspace_settings ws on ws.workspace_id=s.workspace_id
    where ws.workspace_id is null
  ) then
    raise exception 'Inventory ledger migration stopped: stock workspace settings could not be reconstructed from one owner profile and one invoice currency';
  end if;
end $repair$;

alter table public.workspace_settings
  add column if not exists allow_negative_stock boolean not null default false;

create table if not exists public.inventory_stock_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  stock_id uuid not null,
  warehouse_id uuid not null,
  movement_type text not null check (movement_type in (
    'opening_balance','purchase_receipt','sales_dispatch','transfer_out','transfer_in',
    'customer_return','supplier_return','production_consumption','production_output',
    'adjustment','write_off','stock_count_adjustment'
  )),
  quantity_delta numeric(20,6) not null check (quantity_delta <> 0),
  unit text,
  source_document_type text,
  source_document_id text,
  effective_at timestamptz not null default now(),
  posted_at timestamptz not null default now(),
  actor_id uuid references auth.users(id) on delete set null,
  reason text not null check (length(btrim(reason)) > 0),
  idempotency_key uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key)
);
create index if not exists inventory_stock_movements_stock_time_idx
  on public.inventory_stock_movements(workspace_id,stock_id,warehouse_id,effective_at,posted_at);
create index if not exists inventory_stock_movements_source_idx
  on public.inventory_stock_movements(workspace_id,source_document_type,source_document_id)
  where source_document_id is not null;

alter table public.inventory_stock_movements enable row level security;
revoke all on public.inventory_stock_movements from public,anon,authenticated;
grant all on public.inventory_stock_movements to service_role;
drop policy if exists inventory_stock_movements_deny_client on public.inventory_stock_movements;
create policy inventory_stock_movements_deny_client
  on public.inventory_stock_movements for all to anon,authenticated
  using (false) with check (false);

create or replace function public.guard_main_workspace_negative_stock()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_allow_negative boolean := false;
  v_role text := current_setting('request.jwt.claim.role', true);
begin
  if new.quantity >= 0 then return new; end if;
  select coalesce(s.allow_negative_stock,false)
    into v_allow_negative
  from public.workspace_settings s
  where s.workspace_id = new.workspace_id;

  if not coalesce(v_allow_negative,false) then
    raise exception using errcode='23514', message='negative_stock_not_enabled';
  end if;
  if v_role = 'service_role' then return new; end if;
  if auth.uid() is null or not public.has_ws_role(
    new.workspace_id, array['admin'::app_role,'manager'::app_role]
  ) then
    raise exception using errcode='42501', message='negative_stock_requires_admin_or_manager';
  end if;
  return new;
end;
$function$;

create or replace function public.capture_main_workspace_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_delta numeric(20,6);
  v_type text;
  v_reason text;
  v_source_type text;
  v_source_id text;
  v_key uuid;
begin
  if tg_op = 'INSERT' then
    v_delta := new.quantity;
    v_type := 'opening_balance';
    v_reason := 'Opening balance captured from existing stock record';
    v_source_type := 'stock_record';
    v_source_id := new.id::text;
  else
    v_delta := new.quantity - old.quantity;
    if v_delta = 0 then return new; end if;
    v_type := nullif(current_setting('plivex.inventory_movement_type',true),'');
    if coalesce(v_type,'') not in (
      'purchase_receipt','sales_dispatch','transfer_out','transfer_in',
      'customer_return','supplier_return','production_consumption','production_output',
      'adjustment','write_off','stock_count_adjustment'
    ) then v_type := 'adjustment'; end if;
    v_reason := coalesce(nullif(btrim(current_setting('plivex.inventory_reason',true)),''),'Stock quantity changed through an existing workflow');
    v_source_type := nullif(current_setting('plivex.inventory_source_type',true),'');
    v_source_id := nullif(current_setting('plivex.inventory_source_id',true),'');
  end if;

  if v_delta = 0 then return new; end if;
  begin
    v_key := nullif(current_setting('plivex.inventory_idempotency_key',true),'')::uuid;
  exception when others then
    v_key := null;
  end;

  insert into public.inventory_stock_movements (
    workspace_id,stock_id,warehouse_id,movement_type,quantity_delta,unit,
    source_document_type,source_document_id,effective_at,posted_at,actor_id,
    reason,idempotency_key,metadata
  ) values (
    new.workspace_id,new.id,new.warehouse_id,v_type,v_delta,new.unit,
    v_source_type,v_source_id,now(),now(),auth.uid(),v_reason,v_key,
    jsonb_build_object('capture','stock_quantity_trigger','legacy_projection',true)
  );
  return new;
end;
$function$;

revoke all on function public.guard_main_workspace_negative_stock() from public,anon,authenticated;
revoke all on function public.capture_main_workspace_stock_movement() from public,anon,authenticated;
drop trigger if exists main_workspace_stock_negative_guard on public.stock;
create trigger main_workspace_stock_negative_guard
before insert or update of quantity on public.stock
for each row execute function public.guard_main_workspace_negative_stock();
drop trigger if exists main_workspace_stock_movement_capture on public.stock;
create trigger main_workspace_stock_movement_capture
after insert or update of quantity on public.stock
for each row execute function public.capture_main_workspace_stock_movement();

-- One-time opening balance capture for legacy stock rows; subsequent changes are trigger captured.
insert into public.inventory_stock_movements (
  workspace_id,stock_id,warehouse_id,movement_type,quantity_delta,unit,
  source_document_type,source_document_id,actor_id,reason,metadata
)
select s.workspace_id,s.id,s.warehouse_id,'opening_balance',s.quantity,s.unit,
       'stock_record',s.id::text,null,'Opening balance captured during Part 2 ledger migration',
       jsonb_build_object('capture','migration_backfill','legacy_projection',true)
from public.stock s
where s.quantity <> 0
  and not exists (
    select 1 from public.inventory_stock_movements m
    where m.workspace_id=s.workspace_id and m.stock_id=s.id
      and m.movement_type='opening_balance'
  );

create or replace view public.inventory_stock_on_hand
with (security_invoker=true)
as
select workspace_id,stock_id,warehouse_id,
       sum(quantity_delta)::numeric(20,6) as on_hand_quantity,
       max(unit) as unit,
       max(posted_at) as last_movement_posted_at
from public.inventory_stock_movements
group by workspace_id,stock_id,warehouse_id;
revoke all on public.inventory_stock_on_hand from public,anon,authenticated;
grant select on public.inventory_stock_on_hand to service_role;

create table if not exists public.inventory_stock_reservations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  stock_id uuid not null,
  warehouse_id uuid not null,
  source_document_type text not null,
  source_document_id text not null,
  quantity numeric(20,6) not null check (quantity > 0),
  status text not null default 'reserved' check (status in ('reserved','released','fulfilled','cancelled','expired')),
  idempotency_key uuid not null,
  request_fingerprint text not null,
  expires_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  released_at timestamptz,
  release_reason text,
  unique(workspace_id,idempotency_key)
);
create index if not exists inventory_stock_reservations_active_idx
  on public.inventory_stock_reservations(workspace_id,stock_id,warehouse_id,status,expires_at);
alter table public.inventory_stock_reservations enable row level security;
revoke all on public.inventory_stock_reservations from public,anon,authenticated;
grant all on public.inventory_stock_reservations to service_role;
drop policy if exists inventory_stock_reservations_deny_client on public.inventory_stock_reservations;
create policy inventory_stock_reservations_deny_client
  on public.inventory_stock_reservations for all to anon,authenticated
  using(false) with check(false);

create or replace function public.main_workspace_reserve_stock(
  p_workspace_id text,p_stock_id uuid,p_quantity numeric,
  p_source_document_type text,p_source_document_id text,p_idempotency_key uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_stock public.stock%rowtype;
  v_existing public.inventory_stock_reservations%rowtype;
  v_reserved numeric(20,6);
  v_fingerprint text;
  v_id uuid;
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
    if v_existing.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'reservation_id',v_existing.id,'duplicate',true,'status',v_existing.status);
  end if;
  select * into v_stock from public.stock
   where workspace_id=p_workspace_id and id=p_stock_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
  select coalesce(sum(r.quantity),0) into v_reserved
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
  ) values (
    p_workspace_id,p_stock_id,v_stock.warehouse_id,btrim(p_source_document_type),
    btrim(p_source_document_id),p_quantity,p_idempotency_key,v_fingerprint,v_user
  ) returning id into v_id;
  return jsonb_build_object('ok',true,'reservation_id',v_id,'duplicate',false,'status','reserved');
end;
$function$;

create or replace function public.main_workspace_release_stock_reservation(
  p_workspace_id text,p_reservation_id uuid,p_reason text
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_row public.inventory_stock_reservations%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_reason),'') is null then return jsonb_build_object('ok',false,'reason','release_reason_required'); end if;
  select * into v_row from public.inventory_stock_reservations
   where workspace_id=p_workspace_id and id=p_reservation_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','reservation_not_found'); end if;
  if v_row.status<>'reserved' then return jsonb_build_object('ok',true,'status',v_row.status,'duplicate',true); end if;
  update public.inventory_stock_reservations set status='released',released_at=now(),release_reason=left(btrim(p_reason),500)
   where id=p_reservation_id;
  return jsonb_build_object('ok',true,'status','released','duplicate',false);
end;
$function$;

create table if not exists public.inventory_stock_counts (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  count_number text not null,
  status text not null default 'draft' check(status in ('draft','submitted','approved','cancelled')),
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete restrict,
  approval_reason text,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  approved_at timestamptz,
  unique(workspace_id,count_number),
  unique(workspace_id,id)
);
create table if not exists public.inventory_stock_count_lines (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  count_id uuid not null,
  stock_id uuid not null,
  system_quantity numeric(20,6) not null,
  counted_quantity numeric(20,6),
  variance_quantity numeric(20,6) generated always as (counted_quantity-system_quantity) stored,
  counted_by uuid references auth.users(id) on delete set null,
  counted_at timestamptz,
  unique(workspace_id,count_id,stock_id),
  foreign key(workspace_id,count_id) references public.inventory_stock_counts(workspace_id,id) on delete cascade,
  foreign key(stock_id) references public.stock(id) on delete restrict
);
create index if not exists inventory_stock_count_lines_count_idx
  on public.inventory_stock_count_lines(workspace_id,count_id);
alter table public.inventory_stock_counts enable row level security;
alter table public.inventory_stock_count_lines enable row level security;
revoke all on public.inventory_stock_counts,public.inventory_stock_count_lines from public,anon,authenticated;
grant all on public.inventory_stock_counts,public.inventory_stock_count_lines to service_role;
drop policy if exists inventory_stock_counts_deny_client on public.inventory_stock_counts;
create policy inventory_stock_counts_deny_client on public.inventory_stock_counts for all to anon,authenticated using(false) with check(false);
drop policy if exists inventory_stock_count_lines_deny_client on public.inventory_stock_count_lines;
create policy inventory_stock_count_lines_deny_client on public.inventory_stock_count_lines for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_create_stock_count(
  p_workspace_id text,p_warehouse_id uuid,p_count_number text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_count_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_count_number),'') is null or not exists(
    select 1 from public.warehouses where id=p_warehouse_id and workspace_id=p_workspace_id and is_active
  ) then return jsonb_build_object('ok',false,'reason','invalid_stock_count'); end if;
  insert into public.inventory_stock_counts(workspace_id,warehouse_id,count_number,created_by)
   values(p_workspace_id,p_warehouse_id,btrim(p_count_number),v_user) returning id into v_count_id;
  insert into public.inventory_stock_count_lines(workspace_id,count_id,stock_id,system_quantity)
   select p_workspace_id,v_count_id,s.id,s.quantity from public.stock s
   where s.workspace_id=p_workspace_id and s.warehouse_id=p_warehouse_id;
  return jsonb_build_object('ok',true,'count_id',v_count_id);
exception when unique_violation then return jsonb_build_object('ok',false,'reason','count_number_exists');
end;
$function$;

create or replace function public.main_workspace_set_stock_count_line(
  p_workspace_id text,p_count_id uuid,p_stock_id uuid,p_counted_quantity numeric
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_status text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_counted_quantity is null or p_counted_quantity<0 then return jsonb_build_object('ok',false,'reason','invalid_counted_quantity'); end if;
  select status into v_status from public.inventory_stock_counts
   where workspace_id=p_workspace_id and id=p_count_id for update;
  if not found or v_status<>'draft' then return jsonb_build_object('ok',false,'reason','stock_count_not_editable'); end if;
  update public.inventory_stock_count_lines set counted_quantity=p_counted_quantity,counted_by=v_user,counted_at=now()
   where workspace_id=p_workspace_id and count_id=p_count_id and stock_id=p_stock_id;
  if not found then return jsonb_build_object('ok',false,'reason','stock_count_line_not_found'); end if;
  return jsonb_build_object('ok',true);
end;
$function$;

create or replace function public.main_workspace_submit_stock_count(
  p_workspace_id text,p_count_id uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_missing integer;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  perform 1 from public.inventory_stock_counts where workspace_id=p_workspace_id and id=p_count_id and status='draft' for update;
  if not found then return jsonb_build_object('ok',false,'reason','stock_count_not_editable'); end if;
  select count(*) into v_missing from public.inventory_stock_count_lines
   where workspace_id=p_workspace_id and count_id=p_count_id and counted_quantity is null;
  if v_missing>0 then return jsonb_build_object('ok',false,'reason','count_lines_incomplete','missing_lines',v_missing); end if;
  update public.inventory_stock_counts set status='submitted',submitted_at=now()
   where workspace_id=p_workspace_id and id=p_count_id;
  return jsonb_build_object('ok',true,'status','submitted');
end;
$function$;

create or replace function public.main_workspace_approve_stock_count(
  p_workspace_id text,p_count_id uuid,p_reason text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_count public.inventory_stock_counts%rowtype;v_line record;v_changed integer:=0;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_reason),'') is null then return jsonb_build_object('ok',false,'reason','approval_reason_required'); end if;
  select * into v_count from public.inventory_stock_counts
   where workspace_id=p_workspace_id and id=p_count_id for update;
  if not found or v_count.status<>'submitted' then return jsonb_build_object('ok',false,'reason','stock_count_not_submitted'); end if;
  if exists(select 1 from public.inventory_stock_count_lines where workspace_id=p_workspace_id and count_id=p_count_id and counted_quantity is null) then
    return jsonb_build_object('ok',false,'reason','count_lines_incomplete');
  end if;
  perform set_config('plivex.inventory_movement_type','stock_count_adjustment',true);
  perform set_config('plivex.inventory_reason',left(btrim(p_reason),500),true);
  perform set_config('plivex.inventory_source_type','stock_count',true);
  perform set_config('plivex.inventory_source_id',p_count_id::text,true);
  for v_line in
    select l.stock_id,l.counted_quantity,s.quantity
    from public.inventory_stock_count_lines l
    join public.stock s on s.id=l.stock_id and s.workspace_id=l.workspace_id
    where l.workspace_id=p_workspace_id and l.count_id=p_count_id
    order by l.stock_id
    for update of s
  loop
    if v_line.quantity is distinct from v_line.counted_quantity then
      update public.stock set quantity=v_line.counted_quantity,updated_at=now()
       where workspace_id=p_workspace_id and id=v_line.stock_id;
      v_changed:=v_changed+1;
    end if;
  end loop;
  update public.inventory_stock_counts set status='approved',approved_by=v_user,
    approved_at=now(),approval_reason=left(btrim(p_reason),500)
   where workspace_id=p_workspace_id and id=p_count_id;
  return jsonb_build_object('ok',true,'status','approved','adjusted_items',v_changed);
end;
$function$;

create table if not exists public.inventory_batch_controls (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  stock_id uuid not null,
  warehouse_id uuid not null,
  batch_number text not null check(length(btrim(batch_number)) between 1 and 100),
  manufactured_on date,
  expires_on date,
  supplier_reference text,
  quality_status text not null default 'released'
    check(quality_status in ('released','quarantined','recalled','quality_rejected')),
  quality_note text,
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique(workspace_id,stock_id,warehouse_id,batch_number)
);
alter table public.inventory_batch_controls enable row level security;
revoke all on public.inventory_batch_controls from public,anon,authenticated;
grant all on public.inventory_batch_controls to service_role;
drop policy if exists inventory_batch_controls_deny_client on public.inventory_batch_controls;
create policy inventory_batch_controls_deny_client on public.inventory_batch_controls for all to anon,authenticated using(false) with check(false);

create or replace function public.guard_main_workspace_serial_batch_quality()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_quality text;v_expiry date;
begin
  if new.batch_number is null or new.status not in ('in_stock','reserved','sold') then return new; end if;
  select quality_status,expires_on into v_quality,v_expiry
  from public.inventory_batch_controls
  where workspace_id=new.workspace_id and stock_id=new.stock_id
    and warehouse_id=new.warehouse_id and batch_number=new.batch_number;
  if found and (v_quality<>'released' or (v_expiry is not null and v_expiry<current_date)) then
    raise exception using errcode='23514',message='batch_not_allocatable_quality_or_expiry_hold';
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_main_workspace_serial_batch_quality() from public,anon,authenticated;
drop trigger if exists main_workspace_serial_batch_quality_guard on public.inventory_serial_units;
create trigger main_workspace_serial_batch_quality_guard
before insert or update of status,batch_number,warehouse_id on public.inventory_serial_units
for each row execute function public.guard_main_workspace_serial_batch_quality();

revoke all on function public.main_workspace_reserve_stock(text,uuid,numeric,text,text,uuid) from public,anon;
revoke all on function public.main_workspace_release_stock_reservation(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_create_stock_count(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_set_stock_count_line(text,uuid,uuid,numeric) from public,anon;
revoke all on function public.main_workspace_submit_stock_count(text,uuid) from public,anon;
revoke all on function public.main_workspace_approve_stock_count(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_reserve_stock(text,uuid,numeric,text,text,uuid) to authenticated;
grant execute on function public.main_workspace_release_stock_reservation(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_create_stock_count(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_set_stock_count_line(text,uuid,uuid,numeric) to authenticated;
grant execute on function public.main_workspace_submit_stock_count(text,uuid) to authenticated;
grant execute on function public.main_workspace_approve_stock_count(text,uuid,text) to authenticated;

commit;
