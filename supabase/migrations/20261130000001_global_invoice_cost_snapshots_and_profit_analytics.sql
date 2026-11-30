-- Main Workspace invoice-time cost snapshots and currency-separated gross-profit estimates.
begin;

-- Preserve product purchase cost at the moment an invoice is issued. Drafts
-- deliberately remain unsnapshotted until issue time. Historical rows are not
-- backfilled because the current product cost cannot reconstruct past COGS.
alter table global.invoice_items
  add column if not exists unit_cost_minor bigint,
  add column if not exists cost_currency_code text,
  add column if not exists cost_snapshot_source text,
  add column if not exists cost_snapshotted_at timestamptz;

do $cost_constraints$
begin
  if not exists (select 1 from pg_constraint where conrelid='global.invoice_items'::regclass and conname='invoice_items_unit_cost_nonnegative') then
    alter table global.invoice_items add constraint invoice_items_unit_cost_nonnegative
      check (unit_cost_minor is null or unit_cost_minor >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='global.invoice_items'::regclass and conname='invoice_items_cost_currency_format') then
    alter table global.invoice_items add constraint invoice_items_cost_currency_format
      check (cost_currency_code is null or cost_currency_code ~ '^[A-Z]{3}$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='global.invoice_items'::regclass and conname='invoice_items_cost_snapshot_source') then
    alter table global.invoice_items add constraint invoice_items_cost_snapshot_source
      check (cost_snapshot_source is null or cost_snapshot_source = 'product_purchase_cost');
  end if;
end
$cost_constraints$;

create or replace function global.snapshot_invoice_item_product_cost()
returns trigger
language plpgsql
set search_path = pg_catalog, global
as $function$
declare
  v_invoice_status text;
  v_invoice_currency text;
  v_product_cost bigint;
  v_product_currency text;
  v_snapshot_mode boolean := coalesce(current_setting('plivex.cost_snapshot',true),'') = 'on';
begin
  if tg_op='UPDATE' and old.unit_cost_minor is not null then
    new.unit_cost_minor:=old.unit_cost_minor;
    new.cost_currency_code:=old.cost_currency_code;
    new.cost_snapshot_source:=old.cost_snapshot_source;
    new.cost_snapshotted_at:=old.cost_snapshotted_at;
    return new;
  end if;

  new.unit_cost_minor:=null;
  new.cost_currency_code:=null;
  new.cost_snapshot_source:=null;
  new.cost_snapshotted_at:=null;
  if new.product_id is null then return new; end if;

  select i.status,i.currency_code into v_invoice_status,v_invoice_currency
  from global.invoices i
  where i.workspace_id=new.workspace_id and i.id=new.invoice_id;
  if not found or (v_invoice_status='draft' and not v_snapshot_mode) then
    return new;
  end if;

  select p.purchase_cost_minor,p.currency_code into v_product_cost,v_product_currency
  from global.products p
  where p.workspace_id=new.workspace_id and p.id=new.product_id;
  if v_product_cost is not null and v_product_cost>0 and v_product_currency=v_invoice_currency then
    new.unit_cost_minor:=v_product_cost;
    new.cost_currency_code:=v_product_currency;
    new.cost_snapshot_source:='product_purchase_cost';
    new.cost_snapshotted_at:=now();
  end if;
  return new;
end;
$function$;

drop trigger if exists global_invoice_item_product_cost_snapshot on global.invoice_items;
create trigger global_invoice_item_product_cost_snapshot
  before insert or update on global.invoice_items
  for each row execute function global.snapshot_invoice_item_product_cost();

create or replace function global.snapshot_invoice_costs_before_issue()
returns trigger
language plpgsql
set search_path = pg_catalog, global
as $function$
declare
  v_previous_mode text := coalesce(current_setting('plivex.cost_snapshot',true),'');
begin
  if old.status='draft' and new.status not in ('draft','cancelled','void') then
    perform set_config('plivex.cost_snapshot','on',true);
    update global.invoice_items
    set cost_snapshotted_at=null
    where workspace_id=new.workspace_id and invoice_id=new.id and unit_cost_minor is null and product_id is not null;
    perform set_config('plivex.cost_snapshot',v_previous_mode,true);
  end if;
  return new;
end;
$function$;

drop trigger if exists global_invoice_cost_snapshot_before_issue on global.invoices;
create trigger global_invoice_cost_snapshot_before_issue
  before update of status on global.invoices
  for each row execute function global.snapshot_invoice_costs_before_issue();


create or replace function public.global_workspace_nova_analytics(
  p_workspace_id uuid,
  p_months integer default 6
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, global, public
as $function$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_workspace_currency text;
  v_months integer := greatest(1, least(coalesce(p_months,6),24));
  v_start_month date := (date_trunc('month',current_date) - make_interval(months => greatest(1,least(coalesce(p_months,6),24))-1))::date;
  v_next_month date := (date_trunc('month',current_date) + interval '1 month')::date;
  v_sales jsonb := '[]'::jsonb;
  v_gross_profit jsonb := '[]'::jsonb;
  v_expenses jsonb := '[]'::jsonb;
  v_receivables jsonb := '[]'::jsonb;
  v_cashflow jsonb := '[]'::jsonb;
  v_actual_cash jsonb := '[]'::jsonb;
  v_stock_by_unit jsonb := '[]'::jsonb;
  v_stock_movements jsonb := '[]'::jsonb;
  v_warehouse_movements jsonb := '[]'::jsonb;
  v_purchase_orders jsonb := '{}'::jsonb;
  v_purchase_bills jsonb := '[]'::jsonb;
  v_inventory jsonb := '{}'::jsonb;
  v_coverage jsonb := '{}'::jsonb;
  v_insights jsonb := '[]'::jsonb;
  v_has_warehouse_stock boolean := false;
  v_low_stock_count bigint := 0;
  v_low_stock_threshold_count bigint := 0;
  v_active_products bigint := 0;
  v_warehouse_count bigint := 0;
  v_batch_count bigint := 0;
  v_expired_batches bigint := 0;
  v_expiring_batches bigint := 0;
  v_invoice_count bigint := 0;
  v_expense_count bigint := 0;
  v_stock_level_count bigint := 0;
  v_stock_movement_count bigint := 0;
  v_warehouse_stock_count bigint := 0;
  v_warehouse_stock_movement_count bigint := 0;
  v_purchase_order_count bigint := 0;
  v_bank_transaction_count bigint := 0;
begin
  if v_user is null or p_workspace_id is null then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select wm.role into v_role
  from global.workspace_members wm
  where wm.workspace_id=p_workspace_id and wm.user_id=v_user and wm.status='active'
  limit 1;
  if v_role is null or v_role not in ('owner','admin','manager','accountant') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select w.currency_code into v_workspace_currency
  from global.workspaces w where w.id=p_workspace_id;
  if v_workspace_currency is null then
    return jsonb_build_object('ok',false,'reason','workspace_not_found');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'month',x.month,'currency',x.currency_code,'invoice_count',x.invoice_count,
    'sales_minor',x.sales_minor,'paid_minor',x.paid_minor,'outstanding_minor',x.outstanding_minor
  ) order by x.month,x.currency_code),'[]'::jsonb)
  into v_sales
  from (
    select date_trunc('month',i.issue_date)::date as month,i.currency_code,
      count(*)::bigint as invoice_count,
      sum(i.total_minor)::bigint as sales_minor,
      sum(i.amount_paid_minor)::bigint as paid_minor,
      sum(greatest(i.total_minor-i.amount_paid_minor,0))::bigint as outstanding_minor
    from global.invoices i
    where i.workspace_id=p_workspace_id and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
      and i.issue_date>=v_start_month and i.issue_date<v_next_month
    group by date_trunc('month',i.issue_date)::date,i.currency_code
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object(
    'month',x.month,'currency',x.currency_code,'expense_count',x.expense_count,
    'expenses_minor',x.expenses_minor
  ) order by x.month,x.currency_code),'[]'::jsonb)
  into v_expenses
  from (
    select date_trunc('month',e.expense_date)::date as month,e.currency_code,
      count(*)::bigint as expense_count,sum(e.amount_minor)::bigint as expenses_minor
    from global.expenses e
    where e.workspace_id=p_workspace_id and e.expense_date>=v_start_month and e.expense_date<v_next_month
    group by date_trunc('month',e.expense_date)::date,e.currency_code
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency',x.currency_code,'open_invoice_count',x.open_invoice_count,
    'overdue_invoice_count',x.overdue_invoice_count,'outstanding_minor',x.outstanding_minor,
    'overdue_minor',x.overdue_minor
  ) order by x.currency_code),'[]'::jsonb)
  into v_receivables
  from (
    select i.currency_code,
      count(*) filter(where greatest(i.total_minor-i.amount_paid_minor,0)>0)::bigint as open_invoice_count,
      count(*) filter(where greatest(i.total_minor-i.amount_paid_minor,0)>0 and i.due_date<current_date)::bigint as overdue_invoice_count,
      coalesce(sum(greatest(i.total_minor-i.amount_paid_minor,0)),0)::bigint as outstanding_minor,
      coalesce(sum(greatest(i.total_minor-i.amount_paid_minor,0)) filter(where i.due_date<current_date),0)::bigint as overdue_minor
    from global.invoices i
    where i.workspace_id=p_workspace_id and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
    group by i.currency_code
  ) x;

  with forecast_months as (
    select (date_trunc('month',current_date)+make_interval(months=>g.n))::date as month
    from generate_series(0,2) as g(n)
  ), currencies as (
    select i.currency_code from global.invoices i
    where i.workspace_id=p_workspace_id and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
    union
    select e.currency_code from global.expenses e where e.workspace_id=p_workspace_id
    union
    select coalesce(b.base_currency_code,b.currency_code) from global.purchase_bills b where b.workspace_id=p_workspace_id
    union select v_workspace_currency
  ), receipts as (
    select date_trunc('month',i.due_date)::date as month,i.currency_code,
      sum(greatest(i.total_minor-i.amount_paid_minor,0))::bigint as expected_receivables_minor
    from global.invoices i
    where i.workspace_id=p_workspace_id and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
      and i.due_date>=date_trunc('month',current_date)::date
      and i.due_date<(date_trunc('month',current_date)+interval '3 months')::date
    group by date_trunc('month',i.due_date)::date,i.currency_code
  ), payables as (
    select date_trunc('month',b.due_date)::date as month,
      coalesce(b.base_currency_code,b.currency_code) as currency_code,
      sum(greatest(coalesce(b.base_outstanding_minor,b.total_minor-b.amount_paid_minor),0))::bigint as expected_payables_minor
    from global.purchase_bills b
    where b.workspace_id=p_workspace_id
      and b.due_date>=date_trunc('month',current_date)::date
      and b.due_date<(date_trunc('month',current_date)+interval '3 months')::date
      and lower(coalesce(b.status,'')) not in ('draft','cancelled','void','paid')
    group by date_trunc('month',b.due_date)::date,coalesce(b.base_currency_code,b.currency_code)
  ), expense_average as (
    select e.currency_code,sum(e.amount_minor)::numeric/3 as average_monthly_expenses_minor,
      count(*)::bigint as expense_sample_count
    from global.expenses e
    where e.workspace_id=p_workspace_id
      and e.expense_date>=(date_trunc('month',current_date)-interval '2 months')::date
      and e.expense_date<v_next_month
    group by e.currency_code
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month',fm.month,'currency',c.currency_code,
    'expected_receivables_minor',coalesce(r.expected_receivables_minor,0),
    'expected_payables_minor',coalesce(p.expected_payables_minor,0),
    'projected_expenses_minor',case when ea.expense_sample_count>0 then round(ea.average_monthly_expenses_minor)::bigint else null end,
    'projected_net_minor',case when ea.expense_sample_count>0 then coalesce(r.expected_receivables_minor,0)-round(ea.average_monthly_expenses_minor)::bigint-coalesce(p.expected_payables_minor,0) else null end,
    'expense_sample_count',coalesce(ea.expense_sample_count,0)
  ) order by fm.month,c.currency_code),'[]'::jsonb)
  into v_cashflow
  from forecast_months fm cross join currencies c
  left join receipts r on r.month=fm.month and r.currency_code=c.currency_code
  left join payables p on p.month=fm.month and p.currency_code=c.currency_code
  left join expense_average ea on ea.currency_code=c.currency_code;

  select coalesce(jsonb_agg(jsonb_build_object(
    'month',x.month,'currency',x.currency_code,'actual_credits',x.actual_credits,
    'actual_debits',x.actual_debits,'net_movement',x.actual_credits-x.actual_debits,
    'transaction_count',x.transaction_count,'matched_count',x.matched_count,'unmatched_count',x.unmatched_count
  ) order by x.month,x.currency_code),'[]'::jsonb),coalesce(sum(x.transaction_count),0)::bigint
  into v_actual_cash,v_bank_transaction_count
  from (
    select date_trunc('month',t.transaction_date)::date as month,t.currency_code,
      coalesce(sum(t.amount) filter(where t.direction='credit'),0)::numeric as actual_credits,
      coalesce(sum(t.amount) filter(where t.direction='debit'),0)::numeric as actual_debits,
      count(*)::bigint as transaction_count,
      count(*) filter(where t.status='matched')::bigint as matched_count,
      count(*) filter(where t.status='unmatched')::bigint as unmatched_count
    from public.bank_statement_transactions t
    join public.bank_statement_imports i on i.workspace_id=t.workspace_id and i.id=t.import_id
    join public.workspace_bank_accounts a on a.workspace_id=t.workspace_id and a.id=i.bank_account_id and a.is_active
    where t.workspace_id=p_workspace_id::text and t.status<>'excluded'
      and t.transaction_date>=v_start_month and t.transaction_date<v_next_month
    group by date_trunc('month',t.transaction_date)::date,t.currency_code
  ) x;

  select exists(select 1 from global.warehouse_stock_levels s where s.workspace_id=p_workspace_id)
  into v_has_warehouse_stock;

  if v_has_warehouse_stock then
    select coalesce(jsonb_agg(jsonb_build_object(
      'unit',x.unit,'stock_record_count',x.stock_record_count,'quantity',x.quantity
    ) order by x.unit),'[]'::jsonb)
    into v_stock_by_unit
    from (
      select p.unit,count(*)::bigint as stock_record_count,sum(s.quantity)::numeric as quantity
      from global.warehouse_stock_levels s
      join global.products p on p.workspace_id=s.workspace_id and p.id=s.product_id
      where s.workspace_id=p_workspace_id
      group by p.unit
    ) x;
    select count(*) filter(where s.reorder_level>0)::bigint,
      count(*) filter(where s.reorder_level>0 and s.quantity<=s.reorder_level)::bigint
    into v_low_stock_threshold_count,v_low_stock_count
    from global.warehouse_stock_levels s where s.workspace_id=p_workspace_id;
  else
    select coalesce(jsonb_agg(jsonb_build_object(
      'unit',x.unit,'stock_record_count',x.stock_record_count,'quantity',x.quantity
    ) order by x.unit),'[]'::jsonb)
    into v_stock_by_unit
    from (
      select p.unit,count(*)::bigint as stock_record_count,sum(s.quantity)::numeric as quantity
      from global.stock_levels s
      join global.products p on p.workspace_id=s.workspace_id and p.id=s.product_id
      where s.workspace_id=p_workspace_id
      group by p.unit
    ) x;
    select count(*) filter(where s.reorder_level>0)::bigint,
      count(*) filter(where s.reorder_level>0 and s.quantity<=s.reorder_level)::bigint
    into v_low_stock_threshold_count,v_low_stock_count
    from global.stock_levels s where s.workspace_id=p_workspace_id;
  end if;

  select count(*)::bigint into v_active_products from global.products
  where workspace_id=p_workspace_id and is_active;
  select count(*)::bigint into v_warehouse_count from global.warehouses
  where workspace_id=p_workspace_id and is_active;
  select count(*)::bigint into v_batch_count from global.inventory_batches
  where workspace_id=p_workspace_id and quantity>0;
  select count(*)::bigint into v_expired_batches from global.inventory_batches
  where workspace_id=p_workspace_id and quantity>0 and expires_on<current_date;
  select count(*)::bigint into v_expiring_batches from global.inventory_batches
  where workspace_id=p_workspace_id and quantity>0 and expires_on between current_date and current_date+30;

  select coalesce(jsonb_agg(jsonb_build_object('movement_type',x.movement_type,'movement_count',x.movement_count) order by x.movement_type),'[]'::jsonb),
    coalesce(sum(x.movement_count),0)::bigint
  into v_stock_movements,v_stock_movement_count
  from (
    select m.movement_type,count(*)::bigint as movement_count
    from global.stock_movements m where m.workspace_id=p_workspace_id
    group by m.movement_type
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('movement_type',x.movement_type,'movement_count',x.movement_count) order by x.movement_type),'[]'::jsonb),
    coalesce(sum(x.movement_count),0)::bigint
  into v_warehouse_movements,v_warehouse_stock_movement_count
  from (
    select m.movement_type,count(*)::bigint as movement_count
    from global.warehouse_stock_movements m where m.workspace_id=p_workspace_id
    group by m.movement_type
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency',x.currency_code,'purchase_order_count',x.purchase_order_count,
    'open_purchase_order_count',x.open_purchase_order_count,'overdue_purchase_order_count',x.overdue_purchase_order_count,
    'outstanding_value_minor',x.outstanding_value_minor
  ) order by x.currency_code),'[]'::jsonb),coalesce(sum(x.purchase_order_count),0)::bigint
  into v_purchase_orders,v_purchase_order_count
  from (
    select po.currency_code,count(distinct po.id)::bigint as purchase_order_count,
      count(distinct po.id) filter(where po.status in ('draft','ordered','partially_received'))::bigint as open_purchase_order_count,
      count(distinct po.id) filter(where po.status in ('ordered','partially_received') and po.expected_date<current_date)::bigint as overdue_purchase_order_count,
      coalesce(sum((greatest(poi.quantity_ordered-poi.quantity_received,0)*poi.unit_cost_minor))::numeric,0)::bigint as outstanding_value_minor
    from global.purchase_orders po
    left join global.purchase_order_items poi on poi.workspace_id=po.workspace_id and poi.purchase_order_id=po.id
    where po.workspace_id=p_workspace_id and po.status<>'cancelled'
    group by po.currency_code
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency',x.currency_code,
    'open_bill_count',x.open_bill_count,
    'overdue_bill_count',x.overdue_bill_count,
    'outstanding_minor',x.outstanding_minor
  ) order by x.currency_code),'[]'::jsonb)
  into v_purchase_bills
  from (
    select coalesce(b.base_currency_code,b.currency_code) as currency_code,
      count(*) filter(where greatest(coalesce(b.base_outstanding_minor,b.total_minor-b.amount_paid_minor),0)>0)::bigint as open_bill_count,
      count(*) filter(where b.due_date<current_date and greatest(coalesce(b.base_outstanding_minor,b.total_minor-b.amount_paid_minor),0)>0)::bigint as overdue_bill_count,
      sum(greatest(coalesce(b.base_outstanding_minor,b.total_minor-b.amount_paid_minor),0))::bigint as outstanding_minor
    from global.purchase_bills b
    where b.workspace_id=p_workspace_id
      and lower(coalesce(b.status,'')) not in ('draft','cancelled','void','paid')
    group by coalesce(b.base_currency_code,b.currency_code)
  ) x;

  -- Gross-profit estimate uses immutable invoice-time snapshots of product
  -- purchase cost. Missing costs or refunds are surfaced as incomplete rather
  -- than silently treating unknown COGS as zero.
  with invoice_costs as (
    select i.id,date_trunc('month',i.issue_date)::date as month,i.currency_code,
      count(ii.id)::bigint as line_count,
      count(ii.id) filter(where ii.unit_cost_minor is not null and ii.cost_currency_code=i.currency_code
        and ii.cost_snapshot_source='product_purchase_cost')::bigint as costed_line_count,
      coalesce(sum(round(ii.quantity*ii.unit_cost_minor)) filter(where ii.unit_cost_minor is not null
        and ii.cost_currency_code=i.currency_code and ii.cost_snapshot_source='product_purchase_cost'),0)::bigint as cogs_minor
    from global.invoices i
    left join global.invoice_items ii on ii.workspace_id=i.workspace_id and ii.invoice_id=i.id
    where i.workspace_id=p_workspace_id
      and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
      and i.issue_date>=v_start_month and i.issue_date<v_next_month
    group by i.id,date_trunc('month',i.issue_date)::date,i.currency_code
  ), monthly_profit as (
    select c.month,c.currency_code,count(*)::bigint as invoice_count,
      coalesce(sum(greatest(i.total_minor-coalesce(i.tax_minor,0),0)),0)::bigint as revenue_minor,
      coalesce(sum(c.cogs_minor),0)::bigint as cost_of_goods_sold_minor,
      coalesce(sum(c.line_count),0)::bigint as invoice_line_count,
      coalesce(sum(c.costed_line_count),0)::bigint as costed_line_count,
      count(*) filter(where coalesce(i.amount_refunded_minor,0)>0)::bigint as refunded_invoice_count
    from invoice_costs c
    join global.invoices i on i.workspace_id=p_workspace_id and i.id=c.id
    group by c.month,c.currency_code
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month',x.month,'currency',x.currency_code,'invoice_count',x.invoice_count,
    'revenue_minor',x.revenue_minor,'cost_of_goods_sold_minor',x.cost_of_goods_sold_minor,
    'gross_profit_minor',case when x.invoice_line_count>0 and x.invoice_line_count=x.costed_line_count
      and x.refunded_invoice_count=0 then x.revenue_minor-x.cost_of_goods_sold_minor else null end,
    'invoice_line_count',x.invoice_line_count,'costed_line_count',x.costed_line_count,
    'refunded_invoice_count',x.refunded_invoice_count,
    'coverage_status',case when x.invoice_line_count=0 then 'no_invoice_lines'
      when x.refunded_invoice_count>0 then 'refunds_need_review'
      when x.costed_line_count<x.invoice_line_count then 'incomplete_cost_snapshots'
      else 'complete' end,
    'cost_basis','product_purchase_cost_snapshot'
  ) order by x.month,x.currency_code),'[]'::jsonb)
  into v_gross_profit
  from monthly_profit x;

  select count(*)::bigint into v_invoice_count from global.invoices where workspace_id=p_workspace_id;
  select count(*)::bigint into v_expense_count from global.expenses where workspace_id=p_workspace_id;
  select count(*)::bigint into v_stock_level_count from global.stock_levels where workspace_id=p_workspace_id;
  select count(*)::bigint into v_warehouse_stock_count from global.warehouse_stock_levels where workspace_id=p_workspace_id;

  v_inventory := jsonb_build_object(
    'active_product_count',v_active_products,'active_warehouse_count',v_warehouse_count,
    'stock_by_unit',v_stock_by_unit,'low_stock_count',case when v_low_stock_threshold_count>0 then v_low_stock_count else null end,
    'low_stock_threshold_count',v_low_stock_threshold_count,
    'low_stock_availability',case when v_low_stock_threshold_count>0 then 'available' else 'not_configured' end,
    'low_stock_source',case when v_has_warehouse_stock then 'warehouse_stock_levels' else 'stock_levels' end,
    'active_batch_count',v_batch_count,'expired_batch_count',v_expired_batches,
    'expiring_within_30_days_count',v_expiring_batches,
    'stock_movements_by_type',v_stock_movements,
    'warehouse_stock_movements_by_type',v_warehouse_movements
  );

  if exists (
    select 1 from global.invoices i
    where i.workspace_id=p_workspace_id
      and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
      and i.due_date<current_date and greatest(i.total_minor-i.amount_paid_minor,0)>0
  ) then
    v_insights := v_insights || jsonb_build_array(jsonb_build_object(
      'type','overdue_receivables','severity','medium',
      'count',(select count(*) from global.invoices i where i.workspace_id=p_workspace_id
        and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
        and i.due_date<current_date and greatest(i.total_minor-i.amount_paid_minor,0)>0)
    ));
  end if;
  if v_low_stock_threshold_count>0 and v_low_stock_count>0 then
    v_insights := v_insights || jsonb_build_array(jsonb_build_object(
      'type','low_stock','severity','medium','count',v_low_stock_count
    ));
  end if;
  if v_expired_batches>0 then
    v_insights := v_insights || jsonb_build_array(jsonb_build_object(
      'type','expired_inventory','severity','high','count',v_expired_batches
    ));
  end if;
  if v_expiring_batches>0 then
    v_insights := v_insights || jsonb_build_array(jsonb_build_object(
      'type','expiring_inventory','severity','medium','count',v_expiring_batches
    ));
  end if;
  if exists (
    select 1 from global.purchase_orders po
    where po.workspace_id=p_workspace_id
      and po.status in ('ordered','partially_received')
      and po.expected_date<current_date
  ) then
    v_insights := v_insights || jsonb_build_array(jsonb_build_object(
      'type','overdue_purchase_orders','severity','medium',
      'count',(select count(*) from global.purchase_orders po where po.workspace_id=p_workspace_id
        and po.status in ('ordered','partially_received') and po.expected_date<current_date)
    ));
  end if;

  v_coverage := jsonb_build_object(
    'invoice_record_count',v_invoice_count,'expense_record_count',v_expense_count,
    'active_product_count',v_active_products,'workspace_stock_record_count',v_stock_level_count,
    'warehouse_stock_record_count',v_warehouse_stock_count,'stock_movement_count',v_stock_movement_count,
    'warehouse_stock_movement_count',v_warehouse_stock_movement_count,'purchase_order_count',v_purchase_order_count,
    'purchase_bill_count',(select count(*)::bigint from global.purchase_bills where workspace_id=p_workspace_id),
    'bank_statement_transaction_count',v_bank_transaction_count,
    'months_requested',v_months,'start_month',v_start_month,'end_month_exclusive',v_next_month
  );

  return jsonb_build_object(
    'ok',true,'source','Global Main Workspace database aggregates',
    'workspace_currency',v_workspace_currency,'as_of_date',current_date,
    'sales',jsonb_build_object('monthly',v_sales,'monthlyInvoiceTotals',v_sales),
    'gross_profit_estimate',v_gross_profit,
    'expenses',jsonb_build_object('monthly',v_expenses,'monthlyRecordedExpenses',v_expenses),
    'receivables',v_receivables,
    'cashflow_forecast',v_cashflow,
    'actual_cash_movements',v_actual_cash,
    'actual_cash_movements_source','imported bank statement transactions',
    'actual_cash_movements_caveat','Imported statement movements only; not a live bank feed or guaranteed current bank balance. Amounts remain separated by currency and excluded rows are omitted.',
    'inventory',v_inventory,
    'purchasing',v_purchase_orders,
    'purchase_bills',v_purchase_bills,
    'insights',v_insights,
    'coverage',v_coverage,
    'limitations',jsonb_build_array(
      'Financial totals are grouped by currency and are never added across currencies.',
      'Low-stock counts use saved reorder levels; zero reorder levels are not treated as configured thresholds.',
      'Forecast expenses are a trailing three-calendar-month average and expected supplier payables use posted purchase bills due in the forecast window; no expense history means projected net cash flow is null.',
      'Avoid recording the same supplier bill again as an expense when interpreting projected net cash flow, or the outflow may be counted twice.',
      'Bank cash movements include only imported statement transactions.',
      'Gross-profit estimates use invoice-time product purchase-cost snapshots, not FIFO/weighted-average inventory accounting; invoices with missing cost snapshots or refunds are marked incomplete.',
      'Historical invoice lines are not backfilled with current product costs because that would misstate historical COGS.',
      'Tax and foreign-exchange valuation are not inferred by this operational analytics function.'
    )
  );
end;
$function$;

revoke all on function public.global_workspace_nova_analytics(uuid,integer) from public, anon;
grant execute on function public.global_workspace_nova_analytics(uuid,integer) to authenticated, service_role;

commit;
