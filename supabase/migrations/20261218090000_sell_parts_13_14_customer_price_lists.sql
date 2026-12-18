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

revoke all on function public.main_workspace_create_sales_price_list(text,text,uuid,text,date,date,integer,jsonb) from public,anon;
revoke all on function public.main_workspace_resolve_sales_price(text,uuid,uuid,numeric,date) from public,anon;
grant execute on function public.main_workspace_create_sales_price_list(text,text,uuid,text,date,date,integer,jsonb) to authenticated;
grant execute on function public.main_workspace_resolve_sales_price(text,uuid,uuid,numeric,date) to authenticated;

commit;
