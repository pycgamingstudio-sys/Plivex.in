-- Part 8: procurement governance, supplier quotations and three-way bill matching.
-- Additive only. No existing order/receipt or accounting journal is rewritten.
begin;

alter table public.purchase_orders
  add column if not exists approval_status text not null default 'approved',
  add column if not exists approval_revision integer not null default 1,
  add column if not exists approved_snapshot jsonb,
  add column if not exists approved_by uuid references auth.users(id) on delete restrict,
  add column if not exists approved_at timestamptz,
  add column if not exists approval_note text;

alter table public.purchase_orders
  alter column approval_status set default 'pending';

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='purchase_orders_approval_status_check' and conrelid='public.purchase_orders'::regclass) then
    alter table public.purchase_orders add constraint purchase_orders_approval_status_check
      check(approval_status in ('pending','approved','rejected','revision_requested','not_required'));
  end if;
  if not exists(select 1 from pg_constraint where conname='purchase_orders_approval_revision_check' and conrelid='public.purchase_orders'::regclass) then
    alter table public.purchase_orders add constraint purchase_orders_approval_revision_check check(approval_revision between 1 and 1000);
  end if;
end
$constraints$;

create index if not exists purchase_orders_approval_queue_idx
  on public.purchase_orders(workspace_id,approval_status,created_at desc);

create or replace function public.main_workspace_guard_approved_purchase_order_snapshot()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  if old.approval_status='approved' and (
    new.approval_status is distinct from old.approval_status
    or new.approved_snapshot is distinct from old.approved_snapshot
    or new.approved_by is distinct from old.approved_by
    or new.approved_at is distinct from old.approved_at
    or new.approval_revision is distinct from old.approval_revision
  ) then
    raise exception using errcode='23514',message='approved_purchase_order_snapshot_is_immutable';
  end if;
  return new;
end;
$function$;
revoke all on function public.main_workspace_guard_approved_purchase_order_snapshot() from public,anon,authenticated;
drop trigger if exists approved_purchase_order_snapshot_immutable on public.purchase_orders;
create trigger approved_purchase_order_snapshot_immutable
  before update on public.purchase_orders
  for each row execute function public.main_workspace_guard_approved_purchase_order_snapshot();




-- Optional workspace-currency threshold lets small operators auto-release low-value POs.
create table if not exists public.workspace_procurement_approval_policies (
  workspace_id text primary key references public.workspace_settings(workspace_id) on delete cascade,
  require_approval boolean not null default true,
  threshold_amount numeric(18,2) check(threshold_amount is null or threshold_amount>=0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.workspace_procurement_approval_policies enable row level security;
revoke all on public.workspace_procurement_approval_policies from public,anon,authenticated;
grant select on public.workspace_procurement_approval_policies to service_role;
drop policy if exists workspace_procurement_approval_policies_deny_client on public.workspace_procurement_approval_policies;
create policy workspace_procurement_approval_policies_deny_client on public.workspace_procurement_approval_policies
  for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_apply_po_approval_policy()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_order public.purchase_orders%rowtype; v_policy public.workspace_procurement_approval_policies%rowtype;
  v_total numeric(18,4); v_require boolean:=true; v_threshold numeric;
begin
  select * into v_order from public.purchase_orders
    where workspace_id=new.workspace_id and id=new.purchase_order_id for update;
  if not found or v_order.approval_status not in ('pending','not_required') or v_order.approved_snapshot is not null then
    return new;
  end if;
  select * into v_policy from public.workspace_procurement_approval_policies
    where workspace_id=new.workspace_id;
  if found then v_require:=v_policy.require_approval; v_threshold:=v_policy.threshold_amount; end if;
  select coalesce(sum(quantity_ordered*unit_cost),0) into v_total
    from public.purchase_order_items where workspace_id=new.workspace_id and purchase_order_id=new.purchase_order_id;
  update public.purchase_orders set approval_status=case
    when not v_require or (v_threshold is not null and v_total<=v_threshold) then 'not_required'
    else 'pending' end,updated_at=now()
  where workspace_id=new.workspace_id and id=new.purchase_order_id;
  return new;
end;
$function$;
revoke all on function public.main_workspace_apply_po_approval_policy() from public,anon,authenticated;
drop trigger if exists purchase_order_apply_approval_policy on public.purchase_order_items;
create trigger purchase_order_apply_approval_policy
  after insert or update of quantity_ordered,unit_cost on public.purchase_order_items
  for each row execute function public.main_workspace_apply_po_approval_policy();

create or replace function public.main_workspace_get_procurement_approval_policy(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_policy public.workspace_procurement_approval_policies%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select * into v_policy from public.workspace_procurement_approval_policies where workspace_id=p_workspace_id;
  if not found then return jsonb_build_object('ok',true,'require_approval',true,'threshold_amount',null); end if;
  return jsonb_build_object('ok',true,'require_approval',v_policy.require_approval,'threshold_amount',v_policy.threshold_amount);
end;
$function$;

create or replace function public.main_workspace_set_procurement_approval_policy(
  p_workspace_id text,p_require_approval boolean,p_threshold_amount numeric default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_require_approval is null or (p_threshold_amount is not null and (p_threshold_amount<0 or p_threshold_amount>999999999999)) then
    return jsonb_build_object('ok',false,'reason','invalid_approval_policy');
  end if;
  insert into public.workspace_procurement_approval_policies(workspace_id,require_approval,threshold_amount,updated_by,updated_at)
  values(p_workspace_id,p_require_approval,p_threshold_amount,v_user,now())
  on conflict(workspace_id) do update set require_approval=excluded.require_approval,
    threshold_amount=excluded.threshold_amount,updated_by=excluded.updated_by,updated_at=now();
  update public.purchase_orders po set approval_status=case
    when not p_require_approval or (p_threshold_amount is not null and
      (select coalesce(sum(i.quantity_ordered*i.unit_cost),0) from public.purchase_order_items i
        where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id)<=p_threshold_amount) then 'not_required'
    else 'pending' end,updated_at=now()
  where po.workspace_id=p_workspace_id and po.approval_status in ('pending','not_required')
    and po.approved_snapshot is null
    and not exists(select 1 from public.purchase_receipts r where r.workspace_id=po.workspace_id and r.purchase_order_id=po.id);
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.approval_policy.updated','workspace',p_workspace_id,
    jsonb_build_object('require_approval',p_require_approval,'threshold_amount',p_threshold_amount));
  return jsonb_build_object('ok',true,'require_approval',p_require_approval,'threshold_amount',p_threshold_amount);
end;
$function$;

-- Block receiving until a manager has approved the immutable order snapshot.
create or replace function public.main_workspace_guard_purchase_receipt_approval()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_approval text;
begin
  select approval_status into v_approval from public.purchase_orders
    where workspace_id=new.workspace_id and id=new.purchase_order_id for share;
  if v_approval not in ('approved','not_required') or v_approval is null then
    raise exception using errcode='23514',message='purchase_order_approval_required';
  end if;
  return new;
end;
$function$;
drop trigger if exists purchase_receipt_requires_approved_order on public.purchase_receipts;
create trigger purchase_receipt_requires_approved_order
  before insert on public.purchase_receipts
  for each row execute function public.main_workspace_guard_purchase_receipt_approval();
revoke all on function public.main_workspace_guard_purchase_receipt_approval() from public,anon,authenticated;

create or replace function public.main_workspace_guard_approved_purchase_order_lines()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_workspace text; v_order_id uuid; v_approval text;
begin
  v_workspace:=case when tg_op='DELETE' then old.workspace_id else new.workspace_id end;
  v_order_id:=case when tg_op='DELETE' then old.purchase_order_id else new.purchase_order_id end;
  select approval_status into v_approval from public.purchase_orders
    where workspace_id=v_workspace and id=v_order_id for share;
  if v_approval='approved' then
    if tg_op='UPDATE'
      and old.workspace_id=new.workspace_id
      and old.purchase_order_id=new.purchase_order_id
      and old.stock_id=new.stock_id
      and old.quantity_ordered=new.quantity_ordered
      and old.unit_cost=new.unit_cost
      and old.currency_code is not distinct from new.currency_code then
      return new; -- receiving may update quantity_received only.
    end if;
    raise exception using errcode='23514',message='approved_purchase_order_lines_are_immutable';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$function$;
revoke all on function public.main_workspace_guard_approved_purchase_order_lines() from public,anon,authenticated;
drop trigger if exists approved_purchase_order_lines_immutable on public.purchase_order_items;
create trigger approved_purchase_order_lines_immutable
  before insert or update or delete on public.purchase_order_items
  for each row execute function public.main_workspace_guard_approved_purchase_order_lines();

create table if not exists public.supplier_purchase_quotes (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  supplier_id uuid not null,
  quote_reference text not null check(length(btrim(quote_reference)) between 1 and 120),
  currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
  valid_until date,
  lead_time_days integer check(lead_time_days is null or lead_time_days between 0 and 3650),
  payment_terms text,
  notes text,
  status text not null default 'received' check(status in ('received','shortlisted','accepted','rejected','expired')),
  request_fingerprint text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,id),
  unique(workspace_id,supplier_id,quote_reference),
  foreign key(workspace_id,supplier_id) references public.suppliers(workspace_id,id) on delete restrict
);
create table if not exists public.supplier_purchase_quote_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  quote_id uuid not null,
  stock_id uuid not null,
  quantity numeric(18,4) not null check(quantity>0),
  unit_price numeric(18,4) not null check(unit_price>=0),
  tax_rate numeric(8,4) not null default 0 check(tax_rate between 0 and 100),
  created_at timestamptz not null default now(),
  foreign key(workspace_id,quote_id) references public.supplier_purchase_quotes(workspace_id,id) on delete cascade,
  foreign key(workspace_id,stock_id) references public.stock(workspace_id,id) on delete restrict,
  unique(workspace_id,quote_id,stock_id)
);
create index if not exists supplier_purchase_quotes_compare_idx
  on public.supplier_purchase_quotes(workspace_id,status,valid_until,supplier_id);

create table if not exists public.supplier_purchase_bills (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  purchase_order_id uuid not null,
  supplier_id uuid not null,
  bill_reference text not null check(length(btrim(bill_reference)) between 1 and 120),
  bill_date date not null,
  currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
  declared_total numeric(18,2) not null check(declared_total>=0),
  matched_total numeric(18,2) not null default 0 check(matched_total>=0),
  variance_total numeric(18,2) not null default 0,
  match_status text not null default 'pending' check(match_status in ('pending','matched','variance','blocked')),
  match_details jsonb not null default '[]'::jsonb,
  request_fingerprint text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,id),
  unique(workspace_id,supplier_id,bill_reference),
  foreign key(workspace_id,purchase_order_id) references public.purchase_orders(workspace_id,id) on delete restrict,
  foreign key(workspace_id,supplier_id) references public.suppliers(workspace_id,id) on delete restrict
);
create index if not exists supplier_purchase_bills_po_idx
  on public.supplier_purchase_bills(workspace_id,purchase_order_id,created_at desc);

alter table public.supplier_purchase_quotes enable row level security;
alter table public.supplier_purchase_quote_items enable row level security;
alter table public.supplier_purchase_bills enable row level security;
revoke all on public.supplier_purchase_quotes,public.supplier_purchase_quote_items,public.supplier_purchase_bills from public,anon,authenticated;
grant select on public.supplier_purchase_quotes,public.supplier_purchase_quote_items,public.supplier_purchase_bills to service_role;
drop policy if exists supplier_purchase_quotes_deny_client on public.supplier_purchase_quotes;
create policy supplier_purchase_quotes_deny_client on public.supplier_purchase_quotes for all to anon,authenticated using(false) with check(false);
drop policy if exists supplier_purchase_quote_items_deny_client on public.supplier_purchase_quote_items;
create policy supplier_purchase_quote_items_deny_client on public.supplier_purchase_quote_items for all to anon,authenticated using(false) with check(false);
drop policy if exists supplier_purchase_bills_deny_client on public.supplier_purchase_bills;
create policy supplier_purchase_bills_deny_client on public.supplier_purchase_bills for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_review_purchase_order(
  p_workspace_id text,p_purchase_order_id uuid,p_decision text,p_note text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_order public.purchase_orders%rowtype;
  v_snapshot jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_decision is null or p_decision not in ('approved','rejected','revision_requested')
    or length(coalesce(p_note,''))>1000 then
    return jsonb_build_object('ok',false,'reason','invalid_review');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;
  if v_order.approval_status not in ('pending','revision_requested') then
    return jsonb_build_object('ok',false,'reason','purchase_order_not_reviewable');
  end if;
  if p_decision='approved' then
    select jsonb_build_object(
      'purchase_order_id',v_order.id,'supplier_id',v_order.supplier_id,
      'supplier_name',v_order.supplier_name,'supplier_reference',v_order.supplier_reference,
      'currency_code',v_order.currency_code,'approval_revision',v_order.approval_revision,
      'items',coalesce(jsonb_agg(jsonb_build_object(
        'line_id',i.id,'stock_id',i.stock_id,'quantity_ordered',i.quantity_ordered,
        'unit_cost',i.unit_cost,'currency_code',i.currency_code
      ) order by i.id),'[]'::jsonb)
    ) into v_snapshot from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=v_order.id;
    if jsonb_array_length(v_snapshot->'items')=0 then
      return jsonb_build_object('ok',false,'reason','purchase_order_has_no_lines');
    end if;
  end if;
  update public.purchase_orders set approval_status=p_decision,
    approved_snapshot=case when p_decision='approved' then v_snapshot else approved_snapshot end,
    approved_by=case when p_decision='approved' then v_user else null end,
    approved_at=case when p_decision='approved' then now() else null end,
    approval_note=nullif(btrim(coalesce(p_note,'')),''),
    status=case when p_decision='rejected' then 'cancelled' when p_decision='approved' then 'ordered' else status end,
    updated_at=now()
  where workspace_id=p_workspace_id and id=v_order.id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.purchase_order.'||p_decision,'purchase_order',v_order.id::text,
    jsonb_build_object('approval_revision',v_order.approval_revision,'note',nullif(btrim(coalesce(p_note,'')),'')));
  return jsonb_build_object('ok',true,'approval_status',p_decision,'purchase_order_id',v_order.id);
end;
$function$;


create or replace function public.main_workspace_revise_purchase_order(
  p_workspace_id text,p_purchase_order_id uuid,p_items jsonb,p_expected_revision integer
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_item jsonb; v_stock uuid; v_qty numeric; v_cost numeric; v_count integer:=0;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or p_expected_revision is null or p_expected_revision<1 then
    return jsonb_build_object('ok',false,'reason','invalid_purchase_order_revision');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;
  if v_order.approval_status<>'revision_requested' or v_order.approval_revision<>p_expected_revision then
    return jsonb_build_object('ok',false,'reason','purchase_order_revision_conflict');
  end if;
  if v_order.created_by<>v_user and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if exists(select 1 from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id and i.quantity_received>0)
    or exists(select 1 from public.purchase_receipt_items ri
      join public.purchase_order_items i on i.workspace_id=ri.workspace_id and i.id=ri.purchase_order_item_id
      where ri.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id) then
    return jsonb_build_object('ok',false,'reason','received_order_cannot_be_revised');
  end if;
  delete from public.purchase_order_items where workspace_id=p_workspace_id and purchase_order_id=p_purchase_order_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity_ordered')::numeric;
      v_cost:=(v_item->>'unit_cost')::numeric;
    exception when others then raise exception 'invalid_purchase_order_revision_line'; end;
    if v_qty<=0 or v_qty<>round(v_qty,4) or v_cost<0 or v_cost<>round(v_cost,4)
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_purchase_order_revision_line';
    end if;
    insert into public.purchase_order_items(workspace_id,purchase_order_id,stock_id,quantity_ordered,unit_cost)
    values(p_workspace_id,p_purchase_order_id,v_stock,v_qty,v_cost);
    v_count:=v_count+1;
  end loop;
  update public.purchase_orders set approval_revision=approval_revision+1,
    approval_status='pending',approved_snapshot=null,approved_by=null,approved_at=null,
    approval_note='Revised; awaiting fresh approval.',updated_at=now()
  where workspace_id=p_workspace_id and id=p_purchase_order_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.purchase_order.revised','purchase_order',p_purchase_order_id::text,
    jsonb_build_object('revision',v_order.approval_revision+1,'line_count',v_count));
  return jsonb_build_object('ok',true,'approval_status','pending','approval_revision',v_order.approval_revision+1);
end;
$function$;

create or replace function public.main_workspace_create_supplier_quote(
  p_workspace_id text,p_supplier_id uuid,p_quote_reference text,p_currency_code text,
  p_valid_until date,p_lead_time_days integer,p_payment_terms text,p_notes text,p_items jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid(); v_quote public.supplier_purchase_quotes%rowtype;
  v_existing public.supplier_purchase_quotes%rowtype; v_fingerprint text;
  v_item jsonb; v_stock uuid; v_qty numeric; v_price numeric; v_tax numeric;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if coalesce(p_currency_code,'') !~ '^[A-Z]{3}(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,
    p_lead_time_days,p_payment_terms,p_notes,p_items)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':supplier-quote:'||p_supplier_id::text||':'||btrim(p_quote_reference),0));
  select * into v_existing from public.supplier_purchase_quotes
    where workspace_id=p_workspace_id and supplier_id=p_supplier_id and quote_reference=btrim(p_quote_reference) for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','quote_reference_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'quote_id',v_existing.id);
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,request_fingerprint,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_fingerprint,v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;


create or replace function public.main_workspace_set_supplier_quote_status(
  p_workspace_id text,p_quote_id uuid,p_status text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quote public.supplier_purchase_quotes%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_status is null or p_status not in ('shortlisted','accepted','rejected') then
    return jsonb_build_object('ok',false,'reason','invalid_quote_status');
  end if;
  select * into v_quote from public.supplier_purchase_quotes
    where workspace_id=p_workspace_id and id=p_quote_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','quote_not_found'); end if;
  if v_quote.status in ('accepted','rejected','expired') then
    return jsonb_build_object('ok',false,'reason','quote_decision_is_final');
  end if;
  if v_quote.valid_until is not null and v_quote.valid_until<current_date then
    return jsonb_build_object('ok',false,'reason','quote_expired');
  end if;
  update public.supplier_purchase_quotes set status=p_status
    where workspace_id=p_workspace_id and id=p_quote_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_quote.'||p_status,'supplier_purchase_quote',p_quote_id::text,
    jsonb_build_object('supplier_id',v_quote.supplier_id,'quote_reference',v_quote.quote_reference));
  return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_by',po.created_by,'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'stock_id',i.stock_id,
      'quantity_ordered',i.quantity_ordered,'unit_cost',i.unit_cost) order by i.id)
      from public.purchase_order_items i where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),'[]'::jsonb)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
  v_existing public.supplier_purchase_bills%rowtype; v_fingerprint text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or coalesce(p_currency_code,'') !~ '^[A-Z]{3}    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status not in ('approved','not_required') then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_purchase_order_id,btrim(p_bill_reference),p_bill_date,
    p_currency_code,p_declared_total,p_tolerance)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':supplier-bill:'||v_supplier::text||':'||btrim(p_bill_reference),0));
  select * into v_existing from public.supplier_purchase_bills
    where workspace_id=p_workspace_id and supplier_id=v_supplier and bill_reference=btrim(p_bill_reference) for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','bill_reference_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'bill_id',v_existing.id,
      'match_status',v_existing.match_status,'variance_total',v_existing.variance_total);
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and v_received_total<=v_order_total+p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,request_fingerprint,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_fingerprint,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'duplicate',false,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_get_procurement_approval_policy(text) from public,anon;
revoke all on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) from public,anon;
revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_set_supplier_quote_status(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_get_procurement_approval_policy(text) to authenticated;
grant execute on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) to authenticated;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_set_supplier_quote_status(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or coalesce(p_currency_code,'') !~ '^[A-Z]{3}
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,
    p_lead_time_days,p_payment_terms,p_notes,p_items)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':supplier-quote:'||p_supplier_id::text||':'||btrim(p_quote_reference),0));
  select * into v_existing from public.supplier_purchase_quotes
    where workspace_id=p_workspace_id and supplier_id=p_supplier_id and quote_reference=btrim(p_quote_reference) for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','quote_reference_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'quote_id',v_existing.id);
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,request_fingerprint,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_fingerprint,v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;


create or replace function public.main_workspace_set_supplier_quote_status(
  p_workspace_id text,p_quote_id uuid,p_status text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quote public.supplier_purchase_quotes%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_status is null or p_status not in ('shortlisted','accepted','rejected') then
    return jsonb_build_object('ok',false,'reason','invalid_quote_status');
  end if;
  select * into v_quote from public.supplier_purchase_quotes
    where workspace_id=p_workspace_id and id=p_quote_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','quote_not_found'); end if;
  if v_quote.status in ('accepted','rejected','expired') then
    return jsonb_build_object('ok',false,'reason','quote_decision_is_final');
  end if;
  if v_quote.valid_until is not null and v_quote.valid_until<current_date then
    return jsonb_build_object('ok',false,'reason','quote_expired');
  end if;
  update public.supplier_purchase_quotes set status=p_status
    where workspace_id=p_workspace_id and id=p_quote_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_quote.'||p_status,'supplier_purchase_quote',p_quote_id::text,
    jsonb_build_object('supplier_id',v_quote.supplier_id,'quote_reference',v_quote.quote_reference));
  return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_by',po.created_by,'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'stock_id',i.stock_id,
      'quantity_ordered',i.quantity_ordered,'unit_cost',i.unit_cost) order by i.id)
      from public.purchase_order_items i where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),'[]'::jsonb)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
  v_existing public.supplier_purchase_bills%rowtype; v_fingerprint text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or coalesce(p_currency_code,'') !~ '^[A-Z]{3}
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status not in ('approved','not_required') then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_purchase_order_id,btrim(p_bill_reference),p_bill_date,
    p_currency_code,p_declared_total,p_tolerance)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':supplier-bill:'||v_supplier::text||':'||btrim(p_bill_reference),0));
  select * into v_existing from public.supplier_purchase_bills
    where workspace_id=p_workspace_id and supplier_id=v_supplier and bill_reference=btrim(p_bill_reference) for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','bill_reference_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'bill_id',v_existing.id,
      'match_status',v_existing.match_status,'variance_total',v_existing.variance_total);
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and v_received_total<=v_order_total+p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,request_fingerprint,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_fingerprint,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'duplicate',false,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_get_procurement_approval_policy(text) from public,anon;
revoke all on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) from public,anon;
revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_set_supplier_quote_status(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_get_procurement_approval_policy(text) to authenticated;
grant execute on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) to authenticated;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_set_supplier_quote_status(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or coalesce(p_currency_code,'') !~ '^[A-Z]{3}
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status not in ('approved','not_required') then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_purchase_order_id,btrim(p_bill_reference),p_bill_date,
    p_currency_code,p_declared_total,p_tolerance)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':supplier-bill:'||v_supplier::text||':'||btrim(p_bill_reference),0));
  select * into v_existing from public.supplier_purchase_bills
    where workspace_id=p_workspace_id and supplier_id=v_supplier and bill_reference=btrim(p_bill_reference) for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','bill_reference_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'bill_id',v_existing.id,
      'match_status',v_existing.match_status,'variance_total',v_existing.variance_total);
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and v_received_total<=v_order_total+p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,request_fingerprint,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_fingerprint,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'duplicate',false,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_get_procurement_approval_policy(text) from public,anon;
revoke all on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) from public,anon;
revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_set_supplier_quote_status(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_get_procurement_approval_policy(text) to authenticated;
grant execute on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) to authenticated;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_set_supplier_quote_status(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or coalesce(p_currency_code,'') !~ '^[A-Z]{3}
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,
    p_lead_time_days,p_payment_terms,p_notes,p_items)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':supplier-quote:'||p_supplier_id::text||':'||btrim(p_quote_reference),0));
  select * into v_existing from public.supplier_purchase_quotes
    where workspace_id=p_workspace_id and supplier_id=p_supplier_id and quote_reference=btrim(p_quote_reference) for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','quote_reference_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'quote_id',v_existing.id);
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,request_fingerprint,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_fingerprint,v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;


create or replace function public.main_workspace_set_supplier_quote_status(
  p_workspace_id text,p_quote_id uuid,p_status text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quote public.supplier_purchase_quotes%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_status is null or p_status not in ('shortlisted','accepted','rejected') then
    return jsonb_build_object('ok',false,'reason','invalid_quote_status');
  end if;
  select * into v_quote from public.supplier_purchase_quotes
    where workspace_id=p_workspace_id and id=p_quote_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','quote_not_found'); end if;
  if v_quote.status in ('accepted','rejected','expired') then
    return jsonb_build_object('ok',false,'reason','quote_decision_is_final');
  end if;
  if v_quote.valid_until is not null and v_quote.valid_until<current_date then
    return jsonb_build_object('ok',false,'reason','quote_expired');
  end if;
  update public.supplier_purchase_quotes set status=p_status
    where workspace_id=p_workspace_id and id=p_quote_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_quote.'||p_status,'supplier_purchase_quote',p_quote_id::text,
    jsonb_build_object('supplier_id',v_quote.supplier_id,'quote_reference',v_quote.quote_reference));
  return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_by',po.created_by,'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'stock_id',i.stock_id,
      'quantity_ordered',i.quantity_ordered,'unit_cost',i.unit_cost) order by i.id)
      from public.purchase_order_items i where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),'[]'::jsonb)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
  v_existing public.supplier_purchase_bills%rowtype; v_fingerprint text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or coalesce(p_currency_code,'') !~ '^[A-Z]{3}
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status not in ('approved','not_required') then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_purchase_order_id,btrim(p_bill_reference),p_bill_date,
    p_currency_code,p_declared_total,p_tolerance)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':supplier-bill:'||v_supplier::text||':'||btrim(p_bill_reference),0));
  select * into v_existing from public.supplier_purchase_bills
    where workspace_id=p_workspace_id and supplier_id=v_supplier and bill_reference=btrim(p_bill_reference) for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','bill_reference_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'bill_id',v_existing.id,
      'match_status',v_existing.match_status,'variance_total',v_existing.variance_total);
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and v_received_total<=v_order_total+p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,request_fingerprint,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_fingerprint,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'duplicate',false,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_get_procurement_approval_policy(text) from public,anon;
revoke all on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) from public,anon;
revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_set_supplier_quote_status(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_get_procurement_approval_policy(text) to authenticated;
grant execute on function public.main_workspace_set_procurement_approval_policy(text,boolean,numeric) to authenticated;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_set_supplier_quote_status(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or coalesce(p_currency_code,'') !~ '^[A-Z]{3}
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;

    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
 or nullif(btrim(p_quote_reference),'') is null
    or length(p_quote_reference)>120 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200
    or (p_lead_time_days is not null and p_lead_time_days not between 0 and 3650) then
    return jsonb_build_object('ok',false,'reason','invalid_quote');
  end if;
  if not exists(select 1 from public.suppliers where workspace_id=p_workspace_id and id=p_supplier_id and status='approved') then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  insert into public.supplier_purchase_quotes(workspace_id,supplier_id,quote_reference,currency_code,valid_until,lead_time_days,payment_terms,notes,created_by)
  values(p_workspace_id,p_supplier_id,btrim(p_quote_reference),p_currency_code,p_valid_until,p_lead_time_days,
    left(nullif(btrim(coalesce(p_payment_terms,'')),''),200),left(nullif(btrim(coalesce(p_notes,'')),''),1000),v_user)
  returning * into v_quote;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_stock:=(v_item->>'stock_id')::uuid; v_qty:=(v_item->>'quantity')::numeric;
      v_price:=(v_item->>'unit_price')::numeric; v_tax:=coalesce((v_item->>'tax_rate')::numeric,0);
    exception when others then raise exception 'invalid_supplier_quote_line'; end;
    if v_qty<=0 or v_price<0 or v_tax<0 or v_tax>100
      or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      raise exception 'invalid_supplier_quote_line';
    end if;
    insert into public.supplier_purchase_quote_items(workspace_id,quote_id,stock_id,quantity,unit_price,tax_rate)
    values(p_workspace_id,v_quote.id,v_stock,v_qty,v_price,v_tax);
  end loop;
  return jsonb_build_object('ok',true,'quote_id',v_quote.id);
end;
$function$;

create or replace function public.main_workspace_list_procurement_comparison(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_quotes jsonb; v_orders jsonb; v_bills jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',q.id,'supplier_id',q.supplier_id,'supplier_name',s.supplier_name,
    'quote_reference',q.quote_reference,'currency_code',q.currency_code,'valid_until',q.valid_until,
    'lead_time_days',q.lead_time_days,'payment_terms',q.payment_terms,'status',q.status,
    'items',coalesce((select jsonb_agg(jsonb_build_object('stock_id',qi.stock_id,'stock_name',st.name,
      'quantity',qi.quantity,'unit_price',qi.unit_price,'tax_rate',qi.tax_rate)
      order by st.name) from public.supplier_purchase_quote_items qi
      join public.stock st on st.workspace_id=qi.workspace_id and st.id=qi.stock_id
      where qi.workspace_id=q.workspace_id and qi.quote_id=q.id),'[]'::jsonb)
  ) order by q.created_at desc),'[]'::jsonb) into v_quotes
  from public.supplier_purchase_quotes q join public.suppliers s on s.workspace_id=q.workspace_id and s.id=q.supplier_id
  where q.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'supplier_name',po.supplier_name,
    'status',po.status,'approval_status',po.approval_status,'approval_revision',po.approval_revision,
    'created_at',po.created_at,'approved_at',po.approved_at,
    'total',coalesce((select sum(i.quantity_ordered*i.unit_cost) from public.purchase_order_items i
      where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id),0)
  ) order by po.created_at desc),'[]'::jsonb) into v_orders
  from public.purchase_orders po where po.workspace_id=p_workspace_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'purchase_order_id',b.purchase_order_id,
    'bill_reference',b.bill_reference,'bill_date',b.bill_date,'currency_code',b.currency_code,
    'declared_total',b.declared_total,'matched_total',b.matched_total,'variance_total',b.variance_total,
    'match_status',b.match_status,'match_details',b.match_details,'created_at',b.created_at)
    order by b.created_at desc),'[]'::jsonb) into v_bills
  from public.supplier_purchase_bills b where b.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'quotes',v_quotes,'purchase_orders',v_orders,'bills',v_bills);
end;
$function$;

create or replace function public.main_workspace_match_supplier_bill(
  p_workspace_id text,p_purchase_order_id uuid,p_bill_reference text,p_bill_date date,
  p_currency_code text,p_declared_total numeric,p_tolerance numeric default 0.01
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype;
  v_supplier uuid; v_order_total numeric; v_received_total numeric; v_status text;
  v_variance numeric; v_details jsonb; v_bill public.supplier_purchase_bills%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_bill_reference),'') is null or length(p_bill_reference)>120
    or p_bill_date is null or p_currency_code !~ '^[A-Z]{3}$'
    or p_declared_total is null or p_declared_total<0
    or p_tolerance is null or p_tolerance<0 or p_tolerance>100000 then
    return jsonb_build_object('ok',false,'reason','invalid_supplier_bill');
  end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=p_purchase_order_id for share;
  if not found or v_order.approval_status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_purchase_order_required');
  end if;
  v_supplier:=v_order.supplier_id;
  if v_supplier is null then return jsonb_build_object('ok',false,'reason','supplier_identity_missing'); end if;
  if coalesce(v_order.currency_code,p_currency_code)<>p_currency_code then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;
  select coalesce(sum(i.quantity_ordered*i.unit_cost),0) into v_order_total
    from public.purchase_order_items i
    where i.workspace_id=p_workspace_id and i.purchase_order_id=p_purchase_order_id;
  select coalesce(sum(ri.quantity*poi.unit_cost),0) into v_received_total
    from public.purchase_receipt_items ri
    join public.purchase_order_items poi
      on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=p_workspace_id and poi.purchase_order_id=p_purchase_order_id;
  v_details:=jsonb_build_object('po_total',v_order_total,'received_value',v_received_total,
    'bill_total',p_declared_total,'currency_code',p_currency_code,
    'receipt_ids',(select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
      from public.purchase_receipts r where r.workspace_id=p_workspace_id and r.purchase_order_id=p_purchase_order_id));
  v_variance:=round(p_declared_total-v_received_total,2);
  v_status:=case when abs(v_variance)<=p_tolerance and abs(v_order_total-v_received_total)<=p_tolerance then 'matched' else 'variance' end;
  insert into public.supplier_purchase_bills(workspace_id,purchase_order_id,supplier_id,bill_reference,bill_date,
    currency_code,declared_total,matched_total,variance_total,match_status,match_details,created_by)
  values(p_workspace_id,p_purchase_order_id,v_supplier,btrim(p_bill_reference),p_bill_date,p_currency_code,
    p_declared_total,v_received_total,v_variance,v_status,v_details,v_user)
  returning * into v_bill;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_bill.'||v_status,'supplier_purchase_bill',v_bill.id::text,v_details||jsonb_build_object('variance_total',v_variance));
  return jsonb_build_object('ok',true,'bill_id',v_bill.id,'match_status',v_status,
    'po_total',v_order_total,'received_total',v_received_total,'bill_total',p_declared_total,'variance_total',v_variance);
end;
$function$;

revoke all on function public.main_workspace_review_purchase_order(text,uuid,text,text) from public,anon;
revoke all on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) from public,anon;
revoke all on function public.main_workspace_list_procurement_comparison(text) from public,anon;
revoke all on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) from public,anon;
grant execute on function public.main_workspace_review_purchase_order(text,uuid,text,text) to authenticated;
grant execute on function public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb) to authenticated;
grant execute on function public.main_workspace_list_procurement_comparison(text) to authenticated;
grant execute on function public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric) to authenticated;

commit;
