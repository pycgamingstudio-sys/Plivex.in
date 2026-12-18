-- Parts 18-20: Sales Intelligence, Distributor Network and Enterprise Governance.
-- Uses existing invoices, sales orders, inventory, customer portal grants and approval/audit systems.
-- No Tax Engine calculation or rule is modified.
begin;

-- Part 18: server-side workspace-scoped intelligence with actuals and clearly-labelled forecast.
create index if not exists sales_orders_workspace_date_idx
 on public.sales_orders(workspace_id,order_date desc,currency_code);
create index if not exists sales_order_items_workspace_order_idx
 on public.sales_order_items(workspace_id,sales_order_id);
create index if not exists invoices_workspace_issue_date_idx
 on public.invoices(workspace_id,issue_date desc,currency);

create or replace function public.main_workspace_sales_intelligence(
 p_workspace_id text,p_from date default (current_date-interval '180 days')::date,
 p_to date default current_date
) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_monthly jsonb;v_customers jsonb;v_products jsonb;
 v_summary jsonb;v_forecast jsonb;v_demand jsonb;v_currency_totals jsonb;v_currency text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>730 then
  return jsonb_build_object('ok',false,'reason','invalid_date_range');
 end if;
 select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('month',m.month_start,'currency',m.currency,
   'invoice_count',m.invoice_count,'invoice_total',m.invoice_total,'paid_count',m.paid_count,
   'open_count',m.open_count,'order_count',m.order_count,'order_total',m.order_total)
   order by m.month_start,m.currency),'[]'::jsonb) into v_monthly
 from (
  select x.month_start,x.currency,sum(x.invoice_count)::bigint invoice_count,
   sum(x.invoice_total)::numeric invoice_total,sum(x.paid_count)::bigint paid_count,
   sum(x.open_count)::bigint open_count,sum(x.order_count)::bigint order_count,
   sum(x.order_total)::numeric order_total
  from (
   select date_trunc('month',i.issue_date)::date month_start,upper(coalesce(i.currency,v_currency,'UNK')) currency,
    count(*) invoice_count,sum(i.total) invoice_total,
    count(*) filter(where lower(i.status)='paid') paid_count,
    count(*) filter(where lower(i.status) not in ('paid','cancelled','canceled','draft','void')) open_count,
    0::bigint order_count,0::numeric order_total
   from public.invoices i where i.workspace_id=p_workspace_id and not i.is_draft
    and lower(coalesce(i.status,'')) not in ('cancelled','canceled','draft','void')
    and i.issue_date between p_from and p_to
   group by 1,2
   union all
   select date_trunc('month',o.order_date)::date,upper(coalesce(o.currency_code,v_currency,'UNK')),
    0,0,0,0,count(*)::bigint,sum(o.total)::numeric
   from public.sales_orders o where o.workspace_id=p_workspace_id
    and lower(coalesce(o.status,'')) not in ('cancelled','void','draft')
    and o.order_date between p_from and p_to group by 1,2
  ) x group by x.month_start,x.currency
 ) m;

 select jsonb_build_object(
  'invoice_count',count(*) filter(where not i.is_draft and lower(coalesce(i.status,'')) not in ('cancelled','canceled','draft','void')),
  'paid_invoice_count',count(*) filter(where not i.is_draft and lower(i.status)='paid'),
  'open_invoice_count',count(*) filter(where not i.is_draft and lower(coalesce(i.status,'')) not in ('paid','cancelled','canceled','draft','void')),
  'sales_order_count',(select count(*) from public.sales_orders o where o.workspace_id=p_workspace_id
    and o.order_date between p_from and p_to and lower(coalesce(o.status,'')) not in ('cancelled','void','draft'))
 ) into v_summary
 from public.invoices i where i.workspace_id=p_workspace_id and i.issue_date between p_from and p_to;

 select coalesce(jsonb_agg(jsonb_build_object('currency',x.currency,'invoice_total',x.invoice_total,
  'sales_order_total',x.sales_order_total) order by x.currency),'[]'::jsonb) into v_currency_totals
 from (
  select c.currency,coalesce(i.invoice_total,0) invoice_total,coalesce(o.sales_order_total,0) sales_order_total
  from (select distinct upper(coalesce(currency,v_currency,'UNK')) currency from public.invoices
    where workspace_id=p_workspace_id and issue_date between p_from and p_to and not is_draft
    union select distinct upper(coalesce(currency_code,v_currency,'UNK')) from public.sales_orders
    where workspace_id=p_workspace_id and order_date between p_from and p_to) c
  left join (select upper(coalesce(currency,v_currency,'UNK')) currency,sum(total) invoice_total
    from public.invoices where workspace_id=p_workspace_id and issue_date between p_from and p_to
     and not is_draft and lower(coalesce(status,'')) not in ('cancelled','canceled','draft','void') group by 1) i using(currency)
  left join (select upper(coalesce(currency_code,v_currency,'UNK')) currency,sum(total) sales_order_total
    from public.sales_orders where workspace_id=p_workspace_id and order_date between p_from and p_to
     and lower(coalesce(status,'')) not in ('cancelled','void','draft') group by 1) o using(currency)
 ) x;

 select coalesce(jsonb_agg(jsonb_build_object('client_id',x.client_id,'client_name',x.client_name,
   'invoice_count',x.invoice_count,'lifetime_invoice_value',x.lifetime_invoice_value,'currency',x.currency)
   order by x.lifetime_invoice_value desc),'[]'::jsonb) into v_customers
 from (
  select i.client_id,coalesce(max(c.name),max(i.client_name),'Customer') client_name,
   count(*) invoice_count,sum(i.total)::numeric lifetime_invoice_value,
   upper(coalesce(i.currency,v_currency,'UNK')) currency
  from public.invoices i left join public.clients c on c.workspace_id=i.workspace_id and c.id=i.client_id
  where i.workspace_id=p_workspace_id and not i.is_draft
   and lower(coalesce(i.status,'')) not in ('cancelled','canceled','draft','void')
  group by i.client_id,upper(coalesce(i.currency,v_currency,'UNK'))
  order by sum(i.total) desc limit 10
 ) x;

 select coalesce(jsonb_agg(jsonb_build_object('stock_id',x.stock_id,'product_name',x.product_name,
   'units_sold',x.units_sold,'sales_value',x.sales_value,'estimated_cost',x.estimated_cost,
   'estimated_margin',case when x.estimated_cost is null then null else x.sales_value-x.estimated_cost end,
   'currency',x.currency)
   order by x.sales_value desc),'[]'::jsonb) into v_products
 from (
  select si.stock_id,coalesce(max(st.name),max(si.description),'Product') product_name,
   upper(coalesce(o.currency_code,v_currency,'UNK')) currency,
   sum(si.quantity)::numeric units_sold,sum(si.line_total)::numeric sales_value,
   case when max(upper(coalesce(st.currency_code,v_currency,'UNK'))) =
       upper(coalesce(o.currency_code,v_currency,'UNK'))
       and bool_and(st.purchase_cost is not null)
     then sum(si.quantity*st.purchase_cost)::numeric else null end estimated_cost
  from public.sales_order_items si join public.sales_orders o
   on o.workspace_id=si.workspace_id and o.id=si.sales_order_id
  left join public.stock st on st.workspace_id=si.workspace_id and st.id=si.stock_id
  where si.workspace_id=p_workspace_id and si.stock_id is not null and o.order_date between p_from and p_to
   and lower(coalesce(o.status,'')) not in ('cancelled','void','draft')
  group by si.stock_id,upper(coalesce(o.currency_code,v_currency,'UNK'))
  order by sum(si.line_total) desc limit 10
 ) x;

 -- Simple trailing-three-completed-month average. Forecast is never mixed with actuals.
 select coalesce(jsonb_agg(jsonb_build_object('month',f.month_start,'currency',f.currency,
   'forecast_invoice_value',f.average_monthly_value,'kind','forecast','method','three_completed_month_average')
   order by f.month_start,f.currency),'[]'::jsonb) into v_forecast
 from (
  with completed as (
   select upper(coalesce(i.currency,v_currency,'UNK')) currency,
    date_trunc('month',i.issue_date)::date month_start,sum(i.total)::numeric amount
   from public.invoices i where i.workspace_id=p_workspace_id and not i.is_draft
    and lower(coalesce(i.status,'')) not in ('cancelled','canceled','draft','void')
    and i.issue_date>=date_trunc('month',current_date)-interval '3 months'
    and i.issue_date<date_trunc('month',current_date)
   group by 1,2
  ), averages as (
   select currency,coalesce(sum(amount)/3,0)::numeric average_monthly_value from completed group by currency
  )
  select (date_trunc('month',current_date)::date+(n||' months')::interval)::date month_start,
   a.currency,a.average_monthly_value
  from averages a cross join generate_series(1,3) n
 ) f;
 select coalesce(jsonb_agg(jsonb_build_object('stock_id',x.stock_id,'product_name',x.product_name,
  'units_sold_last_3_months',x.units_sold,'forecast_units_per_month',x.units_sold/3,
  'on_hand',x.on_hand,'estimated_months_of_stock',case when x.units_sold>0 then x.on_hand/(x.units_sold/3) else null end,
  'stockout_risk',case when x.units_sold>0 then x.on_hand<=(x.units_sold/3) else false end)
  order by case when x.units_sold>0 then x.on_hand/(x.units_sold/3) else 999999 end),'[]'::jsonb) into v_demand
 from (
  select si.stock_id,coalesce(max(st.name),max(si.description),'Product') product_name,
   sum(si.quantity)::numeric units_sold,coalesce(max(st.quantity),0)::numeric on_hand
  from public.sales_order_items si join public.sales_orders o
   on o.workspace_id=si.workspace_id and o.id=si.sales_order_id
  left join public.stock st on st.workspace_id=si.workspace_id and st.id=si.stock_id
  where si.workspace_id=p_workspace_id and si.stock_id is not null
   and o.order_date>=date_trunc('month',current_date)-interval '3 months'
   and o.order_date<date_trunc('month',current_date)
   and lower(coalesce(o.status,'')) not in ('cancelled','void','draft')
  group by si.stock_id
 ) x;
 return jsonb_build_object('ok',true,'range',jsonb_build_object('from',p_from,'to',p_to),
  'summary',coalesce(v_summary,'{}'::jsonb),'currency_totals',coalesce(v_currency_totals,'[]'::jsonb),'monthly_actuals',coalesce(v_monthly,'[]'::jsonb),
  'top_customers',coalesce(v_customers,'[]'::jsonb),'product_profitability_estimate',coalesce(v_products,'[]'::jsonb),
  'forecast',coalesce(v_forecast,'[]'::jsonb),'product_demand_forecast',coalesce(v_demand,'[]'::jsonb),
  'forecast_disclaimer','Forecast is a simple historical average, not a guarantee. Product cost is estimated from current purchase_cost.');
end;
$function$;
revoke all on function public.main_workspace_sales_intelligence(text,date,date) from public,anon;
grant execute on function public.main_workspace_sales_intelligence(text,date,date) to authenticated;

-- Part 19: distributor relationship, negotiated price-list link, RFQs and buyer access.
create unique index if not exists clients_workspace_id_id_uidx on public.clients(workspace_id,id);
create table if not exists public.workspace_distributor_accounts (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 client_id uuid not null,
 price_list_id uuid,
 distributor_code text not null,
 status text not null default 'active' check(status in ('active','suspended','closed')),
 credit_limit numeric(18,2) not null default 0 check(credit_limit>=0),
 currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 reorder_enabled boolean not null default true,
 notes text,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,id),unique(workspace_id,client_id),unique(workspace_id,distributor_code),
 foreign key(workspace_id,client_id) references public.clients(workspace_id,id) on delete restrict,
 foreign key(workspace_id,price_list_id) references public.sales_price_lists(workspace_id,id) on delete restrict
);
create table if not exists public.workspace_distributor_rfqs (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 distributor_id uuid not null,
 client_id uuid not null,
 rfq_number text not null,
 status text not null default 'submitted' check(status in ('submitted','under_review','quoted','accepted','declined','cancelled')),
 buyer_note text,
 requested_by uuid not null references auth.users(id) on delete restrict,
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,id),unique(workspace_id,rfq_number),
 foreign key(workspace_id,distributor_id) references public.workspace_distributor_accounts(workspace_id,id) on delete restrict,
 foreign key(workspace_id,client_id) references public.clients(workspace_id,id) on delete restrict
);
create table if not exists public.workspace_distributor_rfq_lines (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null,
 rfq_id uuid not null,
 stock_id uuid not null,
 quantity numeric(18,4) not null check(quantity>0),
 buyer_description text,
 created_at timestamptz not null default now(),
 foreign key(workspace_id,rfq_id) references public.workspace_distributor_rfqs(workspace_id,id) on delete cascade,
 foreign key(workspace_id,stock_id) references public.stock(workspace_id,id) on delete restrict
);
create index if not exists distributor_rfq_inbox_idx
 on public.workspace_distributor_rfqs(workspace_id,status,created_at desc);
create index if not exists distributor_rfq_lines_idx
 on public.workspace_distributor_rfq_lines(workspace_id,rfq_id);

alter table public.workspace_distributor_accounts enable row level security;
alter table public.workspace_distributor_rfqs enable row level security;
alter table public.workspace_distributor_rfq_lines enable row level security;
revoke all on public.workspace_distributor_accounts,public.workspace_distributor_rfqs,public.workspace_distributor_rfq_lines from public,anon,authenticated;
grant all on public.workspace_distributor_accounts,public.workspace_distributor_rfqs,public.workspace_distributor_rfq_lines to service_role;
drop policy if exists distributor_accounts_deny_client on public.workspace_distributor_accounts;
create policy distributor_accounts_deny_client on public.workspace_distributor_accounts for all to anon,authenticated using(false) with check(false);
drop policy if exists distributor_rfqs_deny_client on public.workspace_distributor_rfqs;
create policy distributor_rfqs_deny_client on public.workspace_distributor_rfqs for all to anon,authenticated using(false) with check(false);
drop policy if exists distributor_rfq_lines_deny_client on public.workspace_distributor_rfq_lines;
create policy distributor_rfq_lines_deny_client on public.workspace_distributor_rfq_lines for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_upsert_distributor(
 p_workspace_id text,p_client_id uuid,p_distributor_code text,p_price_list_id uuid,
 p_credit_limit numeric,p_currency_code text,p_notes text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_client_id is null or length(btrim(coalesce(p_distributor_code,''))) not between 2 and 60
  or p_credit_limit is null or p_credit_limit<0 or p_currency_code !~ '^[A-Z]{3}$'
  or (p_notes is not null and length(p_notes)>1000) then
  return jsonb_build_object('ok',false,'reason','invalid_distributor');
 end if;
 if not exists(select 1 from public.clients where workspace_id=p_workspace_id and id=p_client_id) then
  return jsonb_build_object('ok',false,'reason','client_not_found');
 end if;
 if p_price_list_id is not null and not exists(select 1 from public.sales_price_lists
  where workspace_id=p_workspace_id and id=p_price_list_id and is_active
   and currency_code=p_currency_code and (client_id is null or client_id=p_client_id)) then
  return jsonb_build_object('ok',false,'reason','price_list_not_found_or_mismatch');
 end if;
 insert into public.workspace_distributor_accounts(workspace_id,client_id,price_list_id,distributor_code,
  credit_limit,currency_code,notes,created_by)
 values(p_workspace_id,p_client_id,p_price_list_id,upper(btrim(p_distributor_code)),
  p_credit_limit,p_currency_code,nullif(btrim(p_notes),''),v_user)
 on conflict(workspace_id,client_id) do update set price_list_id=excluded.price_list_id,
  distributor_code=excluded.distributor_code,credit_limit=excluded.credit_limit,
  currency_code=excluded.currency_code,notes=excluded.notes,updated_at=now()
 returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales.distributor_upserted','distributor',v_id::text,
  jsonb_build_object('client_id',p_client_id,'credit_limit',p_credit_limit,'currency_code',p_currency_code));
 return jsonb_build_object('ok',true,'distributor_id',v_id);
end;
$function$;

create or replace function public.main_workspace_list_sales_price_lists(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'currency_code',l.currency_code,
  'client_id',l.client_id,'valid_from',l.valid_from,'valid_until',l.valid_until)
  order by l.priority desc,l.name),'[]'::jsonb) into v_rows
 from public.sales_price_lists l where l.workspace_id=p_workspace_id and l.is_active;
 return jsonb_build_object('ok',true,'price_lists',v_rows);
end;
$function$;

create or replace function public.main_workspace_list_distributors(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'client_id',d.client_id,'client_name',c.name,
  'distributor_code',d.distributor_code,'price_list_id',d.price_list_id,'credit_limit',d.credit_limit,
  'currency_code',d.currency_code,'status',d.status,'reorder_enabled',d.reorder_enabled,
  'rfq_count',(select count(*) from public.workspace_distributor_rfqs r where r.workspace_id=d.workspace_id and r.distributor_id=d.id)
 ) order by c.name),'[]'::jsonb) into v_rows
 from public.workspace_distributor_accounts d join public.clients c
  on c.workspace_id=d.workspace_id and c.id=d.client_id where d.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'distributors',v_rows);
end;
$function$;

create or replace function public.main_workspace_create_distributor_rfq(
 p_workspace_id text,p_lines jsonb,p_buyer_note text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_workspace uuid;v_client uuid;v_distributor public.workspace_distributor_accounts%rowtype;
 v_rfq uuid;v_number text;v_line jsonb;v_stock uuid;v_qty numeric;v_seen uuid[]:='{}';
begin
 if v_user is null or p_workspace_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{4}-[0-9a-f]{12}$'
  or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100
  or (p_buyer_note is not null and length(p_buyer_note)>2000) then
  return jsonb_build_object('ok',false,'reason','invalid_rfq');
 end if;
 v_workspace:=p_workspace_id::uuid;
 select a.client_id into v_client from global.customer_portal_access a
 where a.workspace_id=v_workspace and a.user_id=v_user and a.revoked_at is null
 order by a.granted_at desc limit 1;
 if v_client is null then return jsonb_build_object('ok',false,'reason','customer_portal_access_required'); end if;
 select * into v_distributor from public.workspace_distributor_accounts
 where workspace_id=p_workspace_id and client_id=v_client and status='active' for update;
 if not found then return jsonb_build_object('ok',false,'reason','distributor_not_active'); end if;
 for v_line in select value from jsonb_array_elements(p_lines) loop
  if coalesce(v_line->>'stock_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   or coalesce(v_line->>'quantity','') !~ '^[0-9]{1,14}([.][0-9]{1,4})?$' then
   return jsonb_build_object('ok',false,'reason','invalid_rfq_line');
  end if;
  v_stock:=(v_line->>'stock_id')::uuid;v_qty:=(v_line->>'quantity')::numeric;
  if v_qty<=0 or v_qty<>round(v_qty,4) or v_stock=any(v_seen)
   or v_distributor.price_list_id is null
   or not exists(select 1 from public.stock where workspace_id=p_workspace_id and id=v_stock)
   or not exists(select 1 from public.sales_price_list_tiers t
      where t.workspace_id=p_workspace_id and t.price_list_id=v_distributor.price_list_id
       and t.stock_id=v_stock) then
   return jsonb_build_object('ok',false,'reason','invalid_rfq_line');
  end if;
  v_seen:=array_append(v_seen,v_stock);
 end loop;
 v_number:='RFQ-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
 insert into public.workspace_distributor_rfqs(workspace_id,distributor_id,client_id,rfq_number,buyer_note,requested_by)
 values(p_workspace_id,v_distributor.id,v_client,v_number,nullif(btrim(p_buyer_note),''),v_user)
 returning id into v_rfq;
 insert into public.workspace_distributor_rfq_lines(workspace_id,rfq_id,stock_id,quantity,buyer_description)
 select p_workspace_id,v_rfq,(x->>'stock_id')::uuid,(x->>'quantity')::numeric,left(x->>'description',500)
 from jsonb_array_elements(p_lines) x;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales.distributor_rfq_submitted','distributor_rfq',v_rfq::text,
  jsonb_build_object('client_id',v_client,'line_count',jsonb_array_length(p_lines)));
 return jsonb_build_object('ok',true,'rfq_id',v_rfq,'rfq_number',v_number);
end;
$function$;

create or replace function public.main_workspace_list_distributor_rfqs(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_workspace uuid;v_client uuid;v_admin boolean;v_rows jsonb;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 v_admin:=public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]);
 if not coalesce(v_admin,false) then
  if p_workspace_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  v_workspace:=p_workspace_id::uuid;
  select a.client_id into v_client from global.customer_portal_access a
   where a.workspace_id=v_workspace and a.user_id=v_user and a.revoked_at is null
   order by a.granted_at desc limit 1;
  if v_client is null then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'rfq_number',r.rfq_number,'status',r.status,
  'buyer_note',r.buyer_note,'created_at',r.created_at,'client_id',r.client_id,'client_name',c.name,
  'lines',(select coalesce(jsonb_agg(jsonb_build_object('stock_id',l.stock_id,'product_name',s.name,
   'quantity',l.quantity,'description',l.buyer_description) order by s.name),'[]'::jsonb)
   from public.workspace_distributor_rfq_lines l join public.stock s
    on s.workspace_id=l.workspace_id and s.id=l.stock_id
   where l.workspace_id=r.workspace_id and l.rfq_id=r.id)
 ) order by r.created_at desc),'[]'::jsonb) into v_rows
 from public.workspace_distributor_rfqs r join public.clients c
  on c.workspace_id=r.workspace_id and c.id=r.client_id
 where r.workspace_id=p_workspace_id and (coalesce(v_admin,false) or r.client_id=v_client);
 return jsonb_build_object('ok',true,'rfqs',v_rows);
end;
$function$;

create or replace function public.main_workspace_set_distributor_rfq_status(
 p_workspace_id text,p_rfq_id uuid,p_status text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_status not in ('under_review','quoted','accepted','declined') then
  return jsonb_build_object('ok',false,'reason','invalid_rfq_status');
 end if;
 update public.workspace_distributor_rfqs set status=p_status,reviewed_by=v_user,reviewed_at=now(),updated_at=now()
 where workspace_id=p_workspace_id and id=p_rfq_id and status in ('submitted','under_review','quoted');
 if not found then return jsonb_build_object('ok',false,'reason','rfq_not_found_or_final'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales.distributor_rfq_status_changed','distributor_rfq',p_rfq_id::text,jsonb_build_object('status',p_status));
 return jsonb_build_object('ok',true);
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
  v_min_margin numeric:=0;v_max_discount numeric:=100;v_require_below_margin boolean:=false;v_requires_approval boolean:=false;v_require_discount_approval boolean:=true;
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
  select coalesce((select require_discount_approval from public.workspace_sales_governance where workspace_id=p_workspace_id),true) into v_require_discount_approval;
  v_discount_value:=coalesce(v_discount_value,0);
  if v_require_discount_approval and v_discount_type is not null then v_requires_approval:=true; end if;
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
alter function public.main_workspace_create_sales_order(text,uuid,text,jsonb,date,text,uuid)
 rename to main_workspace_create_sales_order_before_governance;
create or replace function public.main_workspace_create_sales_order(
 p_workspace_id text,p_client_id uuid,p_client_name text,p_items jsonb,
 p_expected_date date default null,p_notes text default null,p_idempotency_key uuid default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_result jsonb;v_order_id uuid;v_require_manual boolean;
begin
 v_result:=public.main_workspace_create_sales_order_before_governance(
  p_workspace_id,p_client_id,p_client_name,p_items,p_expected_date,p_notes,p_idempotency_key);
 if coalesce((v_result->>'ok')::boolean,false) is not true
  or coalesce((v_result->>'duplicate')::boolean,false) then return v_result; end if;
 select coalesce(require_price_override_approval,true) into v_require_manual
 from public.workspace_sales_governance where workspace_id=p_workspace_id;
 if coalesce(v_require_manual,true) then
  v_order_id:=nullif(v_result->>'sales_order_id','')::uuid;
  if exists(select 1 from public.sales_order_items i where i.workspace_id=p_workspace_id
    and i.sales_order_id=v_order_id and i.commercial_price_snapshot->>'source'='manual') then
   update public.sales_orders set pricing_approval_status='pending',updated_at=now()
    where workspace_id=p_workspace_id and id=v_order_id and pricing_approval_status='not_required';
   if found then
    insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload,occurred_at)
    values(p_workspace_id,'sales.price_approval_required','sales_order',v_order_id::text,
     'sales-manual-price-approval:'||v_order_id::text,
     jsonb_build_object('status','pending','sales_order_id',v_order_id,'reason','manual_price_override'),
     transaction_timestamp()) on conflict(dedupe_key) do nothing;
    return v_result||jsonb_build_object('pricing_approval_required',true,'pricing_approval_status','pending');
   end if;
  end if;
 end if;
 return v_result;
end;
$function$;
revoke all on function public.main_workspace_create_sales_order_before_governance(text,uuid,text,jsonb,date,text,uuid) from public,anon,authenticated;
revoke all on function public.main_workspace_create_sales_order(text,uuid,text,jsonb,date,text,uuid) from public,anon;
grant execute on function public.main_workspace_create_sales_order(text,uuid,text,jsonb,date,text,uuid) to authenticated;

-- Part 20: auditable governance controls and export request workflow.
create table if not exists public.workspace_sales_governance (
 workspace_id text primary key references public.workspace_settings(workspace_id) on delete cascade,
 require_discount_approval boolean not null default true,
 require_price_override_approval boolean not null default true,
 require_rfq_review boolean not null default true,
 export_requires_admin_approval boolean not null default true,
 audit_retention_days integer not null default 2555 check(audit_retention_days between 365 and 36500),
 session_review_days integer not null default 90 check(session_review_days between 7 and 365),
 updated_by uuid not null references auth.users(id) on delete restrict,
 updated_at timestamptz not null default now()
);
create table if not exists public.workspace_sales_export_requests (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 requested_by uuid not null references auth.users(id) on delete restrict,
 export_scope text not null check(export_scope in ('sales','customers','distributors','audit')),
 date_from date,date_to date,
 status text not null default 'pending' check(status in ('pending','approved','rejected','processing','completed','failed')),
 decision_by uuid references auth.users(id) on delete set null,
 decision_reason text,
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 check(date_from is null or date_to is null or date_from<=date_to)
);
create table if not exists public.workspace_sales_security_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 actor_id uuid,
 event_type text not null check(event_type in ('permission_denied','approval_override','export_requested','export_decided','api_policy_changed','governance_policy_changed','access_reviewed')),
 severity text not null default 'info' check(severity in ('info','warning','critical')),
 entity_type text,entity_id text,metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 occurred_at timestamptz not null default now()
);
create or replace function public.guard_workspace_sales_security_event_immutable()
returns trigger language plpgsql set search_path=pg_catalog,public
as $function$
begin
 raise exception using errcode='55000',message='sales_security_events_are_append_only';
end;
$function$;
drop trigger if exists workspace_sales_security_events_immutable on public.workspace_sales_security_events;
create trigger workspace_sales_security_events_immutable
before update or delete on public.workspace_sales_security_events
for each row execute function public.guard_workspace_sales_security_event_immutable();

create index if not exists sales_export_requests_idx on public.workspace_sales_export_requests(workspace_id,status,created_at desc);
create index if not exists sales_security_events_idx on public.workspace_sales_security_events(workspace_id,occurred_at desc);
alter table public.workspace_sales_governance enable row level security;
alter table public.workspace_sales_export_requests enable row level security;
alter table public.workspace_sales_security_events enable row level security;
revoke all on public.workspace_sales_governance,public.workspace_sales_export_requests,public.workspace_sales_security_events from public,anon,authenticated;
grant all on public.workspace_sales_governance,public.workspace_sales_export_requests,public.workspace_sales_security_events to service_role;
drop policy if exists sales_governance_deny_client on public.workspace_sales_governance;
create policy sales_governance_deny_client on public.workspace_sales_governance for all to anon,authenticated using(false) with check(false);
drop policy if exists sales_export_requests_deny_client on public.workspace_sales_export_requests;
create policy sales_export_requests_deny_client on public.workspace_sales_export_requests for all to anon,authenticated using(false) with check(false);
drop policy if exists sales_security_events_deny_client on public.workspace_sales_security_events;
create policy sales_security_events_deny_client on public.workspace_sales_security_events for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_set_sales_governance(
 p_workspace_id text,p_require_discount_approval boolean,p_require_price_override_approval boolean,
 p_require_rfq_review boolean,p_export_requires_admin_approval boolean,
 p_audit_retention_days integer,p_session_review_days integer
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_require_discount_approval is null or p_require_price_override_approval is null
  or p_require_rfq_review is null or p_export_requires_admin_approval is null
  or p_audit_retention_days not between 365 and 36500 or p_session_review_days not between 7 and 365 then
  return jsonb_build_object('ok',false,'reason','invalid_governance_policy');
 end if;
 insert into public.workspace_sales_governance(workspace_id,require_discount_approval,require_price_override_approval,
  require_rfq_review,export_requires_admin_approval,audit_retention_days,session_review_days,updated_by,updated_at)
 values(p_workspace_id,p_require_discount_approval,p_require_price_override_approval,p_require_rfq_review,
  p_export_requires_admin_approval,p_audit_retention_days,p_session_review_days,v_user,now())
 on conflict(workspace_id) do update set require_discount_approval=excluded.require_discount_approval,
  require_price_override_approval=excluded.require_price_override_approval,require_rfq_review=excluded.require_rfq_review,
  export_requires_admin_approval=excluded.export_requires_admin_approval,audit_retention_days=excluded.audit_retention_days,
  session_review_days=excluded.session_review_days,updated_by=v_user,updated_at=now();
 insert into public.workspace_sales_security_events(workspace_id,actor_id,event_type,severity,metadata)
 values(p_workspace_id,v_user,'governance_policy_changed','warning',jsonb_build_object('area','sales_governance'));
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales.governance_policy_updated','sales_governance',p_workspace_id,
  jsonb_build_object('audit_retention_days',p_audit_retention_days,'session_review_days',p_session_review_days));
 return jsonb_build_object('ok',true);
end;
$function$;

create or replace function public.main_workspace_request_sales_export(
 p_workspace_id text,p_export_scope text,p_date_from date default null,p_date_to date default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;v_require boolean;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_export_scope not in ('sales','customers','distributors','audit')
  or (p_date_from is not null and p_date_to is not null and p_date_from>p_date_to) then
  return jsonb_build_object('ok',false,'reason','invalid_export_request');
 end if;
 select export_requires_admin_approval into v_require from public.workspace_sales_governance where workspace_id=p_workspace_id;
 insert into public.workspace_sales_export_requests(workspace_id,requested_by,export_scope,date_from,date_to,status)
 values(p_workspace_id,v_user,p_export_scope,p_date_from,p_date_to,case when coalesce(v_require,true) then 'pending' else 'approved' end)
 returning id into v_id;
 insert into public.workspace_sales_security_events(workspace_id,actor_id,event_type,severity,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'export_requested','info','sales_export_request',v_id::text,jsonb_build_object('scope',p_export_scope));
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales.export_requested','sales_export_request',v_id::text,jsonb_build_object('scope',p_export_scope));
 return jsonb_build_object('ok',true,'request_id',v_id,'status',case when coalesce(v_require,true) then 'pending' else 'approved' end);
end;
$function$;

create or replace function public.main_workspace_decide_sales_export(
 p_workspace_id text,p_request_id uuid,p_approve boolean,p_reason text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_approve is null or length(btrim(coalesce(p_reason,'')))<5 or length(p_reason)>500 then
  return jsonb_build_object('ok',false,'reason','decision_reason_required');
 end if;
 update public.workspace_sales_export_requests set status=case when p_approve then 'approved' else 'rejected' end,
  decision_by=v_user,decision_reason=btrim(p_reason),decided_at=now()
 where workspace_id=p_workspace_id and id=p_request_id and status='pending';
 if not found then return jsonb_build_object('ok',false,'reason','export_request_not_pending'); end if;
 insert into public.workspace_sales_security_events(workspace_id,actor_id,event_type,severity,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'export_decided','warning','sales_export_request',p_request_id::text,
  jsonb_build_object('approved',p_approve,'reason',btrim(p_reason)));
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales.export_decided','sales_export_request',p_request_id::text,
  jsonb_build_object('approved',p_approve,'reason',btrim(p_reason)));
 return jsonb_build_object('ok',true,'status',case when p_approve then 'approved' else 'rejected' end);
end;
$function$;

create or replace function public.main_workspace_list_sales_governance(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_policy jsonb;v_exports jsonb;v_events jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select to_jsonb(g) into v_policy from public.workspace_sales_governance g where g.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'scope',x.export_scope,'status',x.status,
  'requested_by',x.requested_by,'created_at',x.created_at,'decision_reason',x.decision_reason)
  order by x.created_at desc),'[]'::jsonb) into v_exports
 from (select id,export_scope,status,requested_by,created_at,decision_reason
  from public.workspace_sales_export_requests where workspace_id=p_workspace_id
  order by created_at desc limit 50) x;
 select coalesce(jsonb_agg(jsonb_build_object('event_type',event_type,'severity',severity,'entity_type',entity_type,
  'entity_id',entity_id,'metadata',metadata,'occurred_at',occurred_at) order by occurred_at desc),'[]'::jsonb)
 into v_events from (select * from public.workspace_sales_security_events
  where workspace_id=p_workspace_id order by occurred_at desc limit 50) e;
 return jsonb_build_object('ok',true,'policy',coalesce(v_policy,'{}'::jsonb),
  'export_requests',coalesce(v_exports,'[]'::jsonb),'security_events',coalesce(v_events,'[]'::jsonb));
end;
$function$;

create or replace function public.global_customer_portal_list_distributor_catalog(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,global
as $function$
declare v_user uuid:=auth.uid();v_client uuid;v_distributor public.workspace_distributor_accounts%rowtype;v_items jsonb;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select a.client_id into v_client from global.customer_portal_access a
 where a.workspace_id=p_workspace_id and a.user_id=v_user and a.revoked_at is null
 order by a.granted_at desc limit 1;
 if v_client is null then return jsonb_build_object('ok',false,'reason','customer_portal_access_required'); end if;
 select * into v_distributor from public.workspace_distributor_accounts
 where workspace_id=p_workspace_id::text and client_id=v_client and status='active';
 if not found then return jsonb_build_object('ok',false,'reason','distributor_not_active'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('stock_id',s.id,'name',s.name,'sku',s.sku,'unit',s.unit,
  'price_tiers',(select coalesce(jsonb_agg(jsonb_build_object('minimum_quantity',t.minimum_quantity,'unit_price',t.unit_price)
    order by t.minimum_quantity),'[]'::jsonb)
    from public.sales_price_list_tiers t where t.workspace_id=s.workspace_id
     and t.price_list_id=v_distributor.price_list_id and t.stock_id=s.id)
 ) order by s.name),'[]'::jsonb) into v_items
 from public.stock s where s.workspace_id=p_workspace_id::text
  and v_distributor.price_list_id is not null
  and exists(select 1 from public.sales_price_list_tiers t
   where t.workspace_id=s.workspace_id and t.price_list_id=v_distributor.price_list_id and t.stock_id=s.id);
 return jsonb_build_object('ok',true,'items',coalesce(v_items,'[]'::jsonb),'currency_code',v_distributor.currency_code);
end;
$function$;

revoke all on function public.global_customer_portal_list_distributor_catalog(uuid) from public,anon;
revoke all on function public.main_workspace_list_sales_price_lists(text) from public,anon;
revoke all on function public.main_workspace_list_distributors(text) from public,anon;
revoke all on function public.main_workspace_create_distributor_rfq(text,jsonb,text) from public,anon;
revoke all on function public.main_workspace_list_distributor_rfqs(text) from public,anon;
revoke all on function public.main_workspace_set_distributor_rfq_status(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_set_sales_governance(text,boolean,boolean,boolean,boolean,integer,integer) from public,anon;
revoke all on function public.main_workspace_request_sales_export(text,text,date,date) from public,anon;
revoke all on function public.main_workspace_decide_sales_export(text,uuid,boolean,text) from public,anon;
revoke all on function public.main_workspace_list_sales_governance(text) from public,anon;
grant execute on function public.global_customer_portal_list_distributor_catalog(uuid) to authenticated;
grant execute on function public.main_workspace_list_sales_price_lists(text) to authenticated;
grant execute on function public.main_workspace_list_distributors(text) to authenticated;
grant execute on function public.main_workspace_create_distributor_rfq(text,jsonb,text) to authenticated;
grant execute on function public.main_workspace_list_distributor_rfqs(text) to authenticated;
grant execute on function public.main_workspace_set_distributor_rfq_status(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_set_sales_governance(text,boolean,boolean,boolean,boolean,integer,integer) to authenticated;
grant execute on function public.main_workspace_request_sales_export(text,text,date,date) to authenticated;
grant execute on function public.main_workspace_decide_sales_export(text,uuid,boolean,text) to authenticated;
grant execute on function public.main_workspace_list_sales_governance(text) to authenticated;

commit;