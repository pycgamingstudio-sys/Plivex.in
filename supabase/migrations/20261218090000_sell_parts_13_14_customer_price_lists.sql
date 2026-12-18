-- Sell Parts 13–14: server-authoritative commercial price lists.
-- Prices are pre-tax commercial inputs. This migration intentionally does not
-- alter tax rates, tax snapshots, tax calculations, or the Tax Engine.
begin;

-- A global primary key does not satisfy the composite workspace FK by itself.
create unique index if not exists clients_workspace_id_id_uidx
  on public.clients(workspace_id,id);

create table if not exists public.sales_price_lists (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  client_id uuid,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  priority integer not null default 0 check (priority between -1000 and 1000),
  valid_from date not null default current_date,
  valid_until date,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (workspace_id,id),
  foreign key (workspace_id,client_id) references public.clients(workspace_id,id) on delete restrict,
  check (valid_until is null or valid_until >= valid_from)
);

create table if not exists public.sales_price_list_tiers (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  price_list_id uuid not null,
  stock_id uuid not null,
  minimum_quantity numeric(18,4) not null check (minimum_quantity > 0),
  unit_price numeric(18,4) not null check (unit_price >= 0),
  created_at timestamptz not null default now(),
  foreign key (workspace_id,price_list_id) references public.sales_price_lists(workspace_id,id) on delete cascade,
  foreign key (workspace_id,stock_id) references public.stock(workspace_id,id) on delete restrict,
  unique (workspace_id,price_list_id,stock_id,minimum_quantity)
);

create index if not exists sales_price_lists_match_idx
  on public.sales_price_lists(workspace_id,client_id,currency_code,is_active,priority desc);
create index if not exists sales_price_list_tiers_lookup_idx
  on public.sales_price_list_tiers(workspace_id,stock_id,minimum_quantity desc);

alter table public.sales_price_lists enable row level security;
alter table public.sales_price_list_tiers enable row level security;
revoke all on public.sales_price_lists, public.sales_price_list_tiers from public,anon,authenticated;
grant all on public.sales_price_lists, public.sales_price_list_tiers to service_role;
drop policy if exists sales_price_lists_deny_client on public.sales_price_lists;
create policy sales_price_lists_deny_client on public.sales_price_lists
  for all to anon,authenticated using (false) with check (false);
drop policy if exists sales_price_list_tiers_deny_client on public.sales_price_list_tiers;
create policy sales_price_list_tiers_deny_client on public.sales_price_list_tiers
  for all to anon,authenticated using (false) with check (false);

create or replace function public.main_workspace_create_sales_price_list(
  p_workspace_id text,p_name text,p_client_id uuid,p_currency_code text,
  p_valid_from date,p_valid_until date,p_priority integer,p_tiers jsonb
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_list public.sales_price_lists%rowtype;
  v_item jsonb;
  v_stock uuid;
  v_min numeric;
  v_price numeric;
  v_seen text[]:='{}';
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_name),'') is null or length(p_name)>120
     or p_currency_code !~ '^[A-Z]{3}$' or p_valid_from is null
     or (p_valid_until is not null and p_valid_until<p_valid_from)
     or coalesce(p_priority,0) not between -1000 and 1000
     or jsonb_typeof(p_tiers) is distinct from 'array'
     or jsonb_array_length(p_tiers) not between 1 and 500 then
    return jsonb_build_object('ok',false,'reason','invalid_price_list');
  end if;
  if p_client_id is not null and not exists(
    select 1 from public.clients where workspace_id=p_workspace_id and id=p_client_id
  ) then return jsonb_build_object('ok',false,'reason','client_not_found'); end if;
  for v_item in select value from jsonb_array_elements(p_tiers) loop
    if coalesce(v_item->>'stock_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(v_item->>'minimum_quantity','') !~ '^[0-9]{1,14}(\.[0-9]{1,4})?$'
       or coalesce(v_item->>'unit_price','') !~ '^[0-9]{1,14}(\.[0-9]{1,4})?$' then
      return jsonb_build_object('ok',false,'reason','invalid_price_tier');
    end if;
    v_stock:=(v_item->>'stock_id')::uuid;
    v_min:=(v_item->>'minimum_quantity')::numeric;
    v_price:=(v_item->>'unit_price')::numeric;
    if v_min<=0 or v_price<0 or v_min<>round(v_min,4) or v_price<>round(v_price,4)
       or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock) then
      return jsonb_build_object('ok',false,'reason','invalid_price_tier');
    end if;
    if v_stock::text||':'||v_min::text=any(v_seen) then
      return jsonb_build_object('ok',false,'reason','duplicate_price_tier');
    end if;
    v_seen:=array_append(v_seen,v_stock::text||':'||v_min::text);
  end loop;
  insert into public.sales_price_lists(workspace_id,name,client_id,currency_code,valid_from,valid_until,priority,created_by)
  values(p_workspace_id,btrim(p_name),p_client_id,p_currency_code,p_valid_from,p_valid_until,coalesce(p_priority,0),v_user)
  returning * into v_list;
  insert into public.sales_price_list_tiers(workspace_id,price_list_id,stock_id,minimum_quantity,unit_price)
  select p_workspace_id,v_list.id,(x->>'stock_id')::uuid,(x->>'minimum_quantity')::numeric,(x->>'unit_price')::numeric
  from jsonb_array_elements(p_tiers) x;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales_price_list.created','sales_price_list',v_list.id::text,
    jsonb_build_object('client_id',p_client_id,'currency_code',p_currency_code,'tier_count',jsonb_array_length(p_tiers)));
  return jsonb_build_object('ok',true,'price_list_id',v_list.id,'tier_count',jsonb_array_length(p_tiers));
end;
$function$;

create or replace function public.main_workspace_resolve_sales_price(
  p_workspace_id text,p_client_id uuid,p_stock_id uuid,p_quantity numeric,p_effective_date date default current_date
) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_currency text;
  v_result jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4)
     or p_effective_date is null or p_stock_id is null then
    return jsonb_build_object('ok',false,'reason','invalid_price_request');
  end if;
  if p_client_id is not null and not exists(select 1 from public.clients where workspace_id=p_workspace_id and id=p_client_id) then
    return jsonb_build_object('ok',false,'reason','client_not_found');
  end if;
  select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;
  if v_currency is null then return jsonb_build_object('ok',false,'reason','workspace_currency_not_ready'); end if;
  select jsonb_build_object('ok',true,'unit_price',t.unit_price,'currency_code',l.currency_code,
      'price_list_id',l.id,'price_list_name',l.name,'minimum_quantity',t.minimum_quantity,
      'customer_specific',l.client_id is not null)
  into v_result
  from public.sales_price_lists l
  join public.sales_price_list_tiers t on t.workspace_id=l.workspace_id and t.price_list_id=l.id
  where l.workspace_id=p_workspace_id and l.is_active
    and l.currency_code=v_currency
    and (l.client_id=p_client_id or l.client_id is null)
    and p_effective_date between l.valid_from and coalesce(l.valid_until,'infinity'::date)
    and t.stock_id=p_stock_id and t.minimum_quantity<=p_quantity
  order by (l.client_id is not null) desc,l.priority desc,t.minimum_quantity desc,l.created_at desc
  limit 1;
  return coalesce(v_result,jsonb_build_object('ok',false,'reason','price_not_found','currency_code',v_currency));
end;
$function$;


-- Discount rules, bundle catalogues and workspace margin policy.
create table if not exists public.sales_price_list_discounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  price_list_id uuid not null,
  stock_id uuid,
  discount_type text not null check (discount_type in ('percent','fixed')),
  discount_value numeric(18,4) not null check (discount_value > 0),
  minimum_quantity numeric(18,4) not null default 1 check (minimum_quantity > 0),
  valid_from date not null default current_date,
  valid_until date,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (workspace_id,price_list_id) references public.sales_price_lists(workspace_id,id) on delete cascade,
  foreign key (workspace_id,stock_id) references public.stock(workspace_id,id) on delete restrict,
  check (discount_type <> 'percent' or discount_value <= 100),
  check (valid_until is null or valid_until >= valid_from)
);
create index if not exists sales_price_list_discounts_match_idx
  on public.sales_price_list_discounts(workspace_id,price_list_id,stock_id,minimum_quantity desc,valid_from,valid_until);

create table if not exists public.sales_product_bundles (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  client_id uuid,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  bundle_price numeric(18,4) not null check (bundle_price >= 0),
  valid_from date not null default current_date,
  valid_until date,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (workspace_id,id),
  foreign key (workspace_id,client_id) references public.clients(workspace_id,id) on delete restrict,
  check (valid_until is null or valid_until >= valid_from)
);
create table if not exists public.sales_product_bundle_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  bundle_id uuid not null,
  stock_id uuid not null,
  quantity numeric(18,4) not null check (quantity > 0),
  foreign key (workspace_id,bundle_id) references public.sales_product_bundles(workspace_id,id) on delete cascade,
  foreign key (workspace_id,stock_id) references public.stock(workspace_id,id) on delete restrict,
  unique (workspace_id,bundle_id,stock_id)
);
create index if not exists sales_product_bundles_match_idx
  on public.sales_product_bundles(workspace_id,client_id,currency_code,is_active,valid_from,valid_until);

create table if not exists public.sales_pricing_policies (
  workspace_id text primary key references public.workspace_settings(workspace_id) on delete cascade,
  minimum_margin_percent numeric(7,4) not null default 0 check (minimum_margin_percent between 0 and 100),
  max_discount_percent numeric(7,4) not null default 100 check (max_discount_percent between 0 and 100),
  require_approval_below_margin boolean not null default false,
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now()
);

alter table public.sales_price_list_discounts enable row level security;
alter table public.sales_product_bundles enable row level security;
alter table public.sales_product_bundle_items enable row level security;
alter table public.sales_pricing_policies enable row level security;
revoke all on public.sales_price_list_discounts,public.sales_product_bundles,
  public.sales_product_bundle_items,public.sales_pricing_policies from public,anon,authenticated;
grant all on public.sales_price_list_discounts,public.sales_product_bundles,
  public.sales_product_bundle_items,public.sales_pricing_policies to service_role;
drop policy if exists sales_price_list_discounts_deny_client on public.sales_price_list_discounts;
create policy sales_price_list_discounts_deny_client on public.sales_price_list_discounts
  for all to anon,authenticated using (false) with check (false);
drop policy if exists sales_product_bundles_deny_client on public.sales_product_bundles;
create policy sales_product_bundles_deny_client on public.sales_product_bundles
  for all to anon,authenticated using (false) with check (false);
drop policy if exists sales_product_bundle_items_deny_client on public.sales_product_bundle_items;
create policy sales_product_bundle_items_deny_client on public.sales_product_bundle_items
  for all to anon,authenticated using (false) with check (false);
drop policy if exists sales_pricing_policies_deny_client on public.sales_pricing_policies;
create policy sales_pricing_policies_deny_client on public.sales_pricing_policies
  for all to anon,authenticated using (false) with check (false);

create or replace function public.main_workspace_create_sales_price_discount(
  p_workspace_id text,p_price_list_id uuid,p_stock_id uuid,p_discount_type text,
  p_discount_value numeric,p_minimum_quantity numeric,p_valid_from date,p_valid_until date
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_price_list_id is null or p_discount_type not in ('percent','fixed')
     or p_discount_value is null or p_discount_value<=0
     or (p_discount_type='percent' and p_discount_value>100)
     or p_minimum_quantity is null or p_minimum_quantity<=0
     or p_minimum_quantity<>round(p_minimum_quantity,4)
     or p_discount_value<>round(p_discount_value,4)
     or p_valid_from is null or (p_valid_until is not null and p_valid_until<p_valid_from)
     or not exists(select 1 from public.sales_price_lists where workspace_id=p_workspace_id and id=p_price_list_id and is_active) then
    return jsonb_build_object('ok',false,'reason','invalid_price_discount');
  end if;
  if p_stock_id is not null and not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=p_stock_id) then
    return jsonb_build_object('ok',false,'reason','stock_item_not_found');
  end if;
  insert into public.sales_price_list_discounts(workspace_id,price_list_id,stock_id,discount_type,
    discount_value,minimum_quantity,valid_from,valid_until,created_by)
  values(p_workspace_id,p_price_list_id,p_stock_id,p_discount_type,p_discount_value,
    p_minimum_quantity,p_valid_from,p_valid_until,v_user) returning id into v_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales_price_discount.created','sales_price_list_discount',v_id::text,
    jsonb_build_object('price_list_id',p_price_list_id,'stock_id',p_stock_id,'discount_type',p_discount_type));
  return jsonb_build_object('ok',true,'discount_id',v_id);
end;
$function$;

create or replace function public.main_workspace_create_sales_bundle(
  p_workspace_id text,p_name text,p_client_id uuid,p_currency_code text,p_bundle_price numeric,
  p_valid_from date,p_valid_until date,p_items jsonb
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;v_item jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_name),'') is null or length(p_name)>160
     or p_currency_code !~ '^[A-Z]{3}$' or p_bundle_price is null or p_bundle_price<0
     or p_bundle_price<>round(p_bundle_price,4) or p_valid_from is null
     or (p_valid_until is not null and p_valid_until<p_valid_from)
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 2 and 100 then
    return jsonb_build_object('ok',false,'reason','invalid_sales_bundle');
  end if;
  if p_client_id is not null and not exists(select 1 from public.clients where workspace_id=p_workspace_id and id=p_client_id) then
    return jsonb_build_object('ok',false,'reason','client_not_found');
  end if;
  if exists(select 1 from jsonb_array_elements(p_items) x
    where coalesce(x->>'stock_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(x->>'quantity','') !~ '^[0-9]{1,14}([.][0-9]{1,4})?$'
       or case when coalesce(x->>'quantity','') ~ '^[0-9]{1,14}([.][0-9]{1,4})?$'
         then (x->>'quantity')::numeric<=0 else true end)
    or (select count(*) from jsonb_array_elements(p_items))
       <> (select count(distinct value->>'stock_id') from jsonb_array_elements(p_items)) then
    return jsonb_build_object('ok',false,'reason','invalid_sales_bundle_items');
  end if;
  if exists(select 1 from jsonb_array_elements(p_items) x
    where not exists(select 1 from public.stock s where s.workspace_id=p_workspace_id and s.id=(x->>'stock_id')::uuid)) then
    return jsonb_build_object('ok',false,'reason','stock_item_not_found');
  end if;
  insert into public.sales_product_bundles(workspace_id,name,client_id,currency_code,bundle_price,
    valid_from,valid_until,created_by)
  values(p_workspace_id,btrim(p_name),p_client_id,p_currency_code,p_bundle_price,p_valid_from,p_valid_until,v_user)
  returning id into v_id;
  insert into public.sales_product_bundle_items(workspace_id,bundle_id,stock_id,quantity)
  select p_workspace_id,v_id,(x->>'stock_id')::uuid,(x->>'quantity')::numeric from jsonb_array_elements(p_items) x;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales_bundle.created','sales_product_bundle',v_id::text,
    jsonb_build_object('item_count',jsonb_array_length(p_items),'currency_code',p_currency_code));
  return jsonb_build_object('ok',true,'bundle_id',v_id);
end;
$function$;

create or replace function public.main_workspace_set_sales_pricing_policy(
  p_workspace_id text,p_minimum_margin_percent numeric,p_max_discount_percent numeric,
  p_require_approval_below_margin boolean
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_minimum_margin_percent is null or p_minimum_margin_percent not between 0 and 100
     or p_max_discount_percent is null or p_max_discount_percent not between 0 and 100
     or p_require_approval_below_margin is null then
    return jsonb_build_object('ok',false,'reason','invalid_pricing_policy');
  end if;
  insert into public.sales_pricing_policies(workspace_id,minimum_margin_percent,max_discount_percent,
    require_approval_below_margin,updated_by,updated_at)
  values(p_workspace_id,p_minimum_margin_percent,p_max_discount_percent,p_require_approval_below_margin,v_user,now())
  on conflict(workspace_id) do update set minimum_margin_percent=excluded.minimum_margin_percent,
    max_discount_percent=excluded.max_discount_percent,require_approval_below_margin=excluded.require_approval_below_margin,
    updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales_pricing_policy.updated','sales_pricing_policy',p_workspace_id,
    jsonb_build_object('minimum_margin_percent',p_minimum_margin_percent,
      'max_discount_percent',p_max_discount_percent,'require_approval_below_margin',p_require_approval_below_margin));
  return jsonb_build_object('ok',true);
end;
$function$;

create or replace function public.main_workspace_list_sales_price_lists(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',l.id,'name',l.name,'client_id',l.client_id,'currency_code',l.currency_code,
    'priority',l.priority,'valid_from',l.valid_from,'valid_until',l.valid_until,'is_active',l.is_active,
    'tiers',(select coalesce(jsonb_agg(jsonb_build_object('stock_id',t.stock_id,'minimum_quantity',t.minimum_quantity,'unit_price',t.unit_price)
      order by t.stock_id,t.minimum_quantity),'[]'::jsonb) from public.sales_price_list_tiers t
      where t.workspace_id=l.workspace_id and t.price_list_id=l.id),
    'discounts',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'stock_id',d.stock_id,'discount_type',d.discount_type,
      'discount_value',d.discount_value,'minimum_quantity',d.minimum_quantity,'valid_from',d.valid_from,'valid_until',d.valid_until)
      order by d.stock_id,d.minimum_quantity),'[]'::jsonb) from public.sales_price_list_discounts d
      where d.workspace_id=l.workspace_id and d.price_list_id=l.id)
  ) order by l.priority desc,l.created_at desc),'[]'::jsonb) into v_rows
  from public.sales_price_lists l where l.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'price_lists',v_rows,
    'policy',(select jsonb_build_object('minimum_margin_percent',minimum_margin_percent,
      'max_discount_percent',max_discount_percent,'require_approval_below_margin',require_approval_below_margin)
      from public.sales_pricing_policies where workspace_id=p_workspace_id));
end;
$function$;

create or replace function public.main_workspace_resolve_sales_price(
  p_workspace_id text,p_client_id uuid,p_stock_id uuid,p_quantity numeric,p_effective_date date default current_date
) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_currency text;v_price_list_id uuid;v_price_list_name text;
  v_base_price numeric;v_minimum_quantity numeric;v_customer_specific boolean;
  v_discount_type text;v_discount_value numeric:=0;v_discount_amount numeric:=0;
  v_unit_price numeric;v_cost numeric;v_margin_amount numeric;v_margin_percent numeric;
  v_min_margin numeric:=0;v_max_discount numeric:=100;v_require_below_margin boolean:=false;v_requires_approval boolean:=false;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4)
     or p_effective_date is null or p_stock_id is null then
    return jsonb_build_object('ok',false,'reason','invalid_price_request');
  end if;
  if p_client_id is not null and not exists(select 1 from public.clients where workspace_id=p_workspace_id and id=p_client_id) then
    return jsonb_build_object('ok',false,'reason','client_not_found');
  end if;
  select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;
  if v_currency is null then return jsonb_build_object('ok',false,'reason','workspace_currency_not_ready'); end if;
  select t.unit_price,l.id,l.name,t.minimum_quantity,(l.client_id is not null)
  into v_base_price,v_price_list_id,v_price_list_name,v_minimum_quantity,v_customer_specific
  from public.sales_price_lists l
  join public.sales_price_list_tiers t on t.workspace_id=l.workspace_id and t.price_list_id=l.id
  where l.workspace_id=p_workspace_id and l.is_active and l.currency_code=v_currency
    and (l.client_id=p_client_id or l.client_id is null)
    and p_effective_date between l.valid_from and coalesce(l.valid_until,'infinity'::date)
    and t.stock_id=p_stock_id and t.minimum_quantity<=p_quantity
  order by (l.client_id is not null) desc,l.priority desc,t.minimum_quantity desc,l.created_at desc limit 1;
  if not found then return jsonb_build_object('ok',false,'reason','price_not_found','currency_code',v_currency); end if;

  select d.discount_type,d.discount_value into v_discount_type,v_discount_value
  from public.sales_price_list_discounts d
  where d.workspace_id=p_workspace_id and d.price_list_id=v_price_list_id
    and (d.stock_id=p_stock_id or d.stock_id is null) and d.minimum_quantity<=p_quantity
    and p_effective_date between d.valid_from and coalesce(d.valid_until,'infinity'::date)
  order by (d.stock_id is not null) desc,d.minimum_quantity desc,d.created_at desc limit 1;
  select minimum_margin_percent,max_discount_percent,require_approval_below_margin
    into v_min_margin,v_max_discount,v_require_below_margin
  from public.sales_pricing_policies where workspace_id=p_workspace_id;
  v_discount_value:=coalesce(v_discount_value,0);
  v_discount_amount:=case when v_discount_type='percent' then v_base_price*v_discount_value/100
    when v_discount_type='fixed' then v_discount_value else 0 end;
  v_discount_amount:=least(v_base_price,v_discount_amount);
  if v_discount_type='percent' and v_discount_value>v_max_discount then
    v_requires_approval:=true;
  end if;
  v_unit_price:=greatest(0,v_base_price-v_discount_amount);
  select purchase_cost into v_cost from public.stock where workspace_id=p_workspace_id and id=p_stock_id;
  v_margin_amount:=v_unit_price-coalesce(v_cost,0);
  v_margin_percent:=case when v_unit_price>0 then (v_margin_amount/v_unit_price)*100 else null end;
  if v_require_below_margin and coalesce(v_margin_percent,-100)<v_min_margin then
    v_requires_approval:=true;
  end if;
  return jsonb_build_object('ok',true,'unit_price',v_unit_price,'base_unit_price',v_base_price,
    'discount_type',v_discount_type,'discount_value',v_discount_value,'discount_amount',v_discount_amount,
    'currency_code',v_currency,'price_list_id',v_price_list_id,'price_list_name',v_price_list_name,
    'minimum_quantity',v_minimum_quantity,'customer_specific',v_customer_specific,
    'margin_amount',v_margin_amount,'margin_percent',v_margin_percent,'requires_approval',v_requires_approval);
end;
$function$;

create or replace function public.main_workspace_list_sales_bundles(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'client_id',b.client_id,
    'currency_code',b.currency_code,'bundle_price',b.bundle_price,'valid_from',b.valid_from,'valid_until',b.valid_until,
    'items',(select coalesce(jsonb_agg(jsonb_build_object('stock_id',i.stock_id,'stock_name',s.name,'quantity',i.quantity)
      order by s.name),'[]'::jsonb) from public.sales_product_bundle_items i
      join public.stock s on s.workspace_id=i.workspace_id and s.id=i.stock_id
      where i.workspace_id=b.workspace_id and i.bundle_id=b.id))
    order by b.created_at desc),'[]'::jsonb) into v_rows
  from public.sales_product_bundles b where b.workspace_id=p_workspace_id and b.is_active;
  return jsonb_build_object('ok',true,'bundles',v_rows);
end;
$function$;

revoke all on function public.main_workspace_create_sales_price_list(text,text,uuid,text,date,date,integer,jsonb) from public,anon;
revoke all on function public.main_workspace_resolve_sales_price(text,uuid,uuid,numeric,date) from public,anon;
grant execute on function public.main_workspace_create_sales_price_list(text,text,uuid,text,date,date,integer,jsonb) to authenticated;
grant execute on function public.main_workspace_resolve_sales_price(text,uuid,uuid,numeric,date) to authenticated;

revoke all on function public.main_workspace_create_sales_price_discount(text,uuid,uuid,text,numeric,numeric,date,date) from public,anon;
revoke all on function public.main_workspace_create_sales_bundle(text,text,uuid,text,numeric,date,date,jsonb) from public,anon;
revoke all on function public.main_workspace_set_sales_pricing_policy(text,numeric,numeric,boolean) from public,anon;
revoke all on function public.main_workspace_list_sales_price_lists(text) from public,anon;
revoke all on function public.main_workspace_list_sales_bundles(text) from public,anon;
grant execute on function public.main_workspace_create_sales_price_discount(text,uuid,uuid,text,numeric,numeric,date,date) to authenticated;
grant execute on function public.main_workspace_create_sales_bundle(text,text,uuid,text,numeric,date,date,jsonb) to authenticated;
grant execute on function public.main_workspace_set_sales_pricing_policy(text,numeric,numeric,boolean) to authenticated;
grant execute on function public.main_workspace_list_sales_price_lists(text) to authenticated;
grant execute on function public.main_workspace_list_sales_bundles(text) to authenticated;

commit;
