-- Main Workspace analytics across the complete Global schema, without capped row samples.
begin;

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
    union select v_workspace_currency
  ), receipts as (
    select date_trunc('month',i.due_date)::date as month,i.currency_code,
      sum(greatest(i.total_minor-i.amount_paid_minor,0))::bigint as expected_receivables_minor
    from global.invoices i
    where i.workspace_id=p_workspace_id and lower(coalesce(i.status,'')) not in ('draft','cancelled','void','written_off')
      and i.due_date>=date_trunc('month',current_date)::date
      and i.due_date<(date_trunc('month',current_date)+interval '3 months')::date
    group by date_trunc('month',i.due_date)::date,i.currency_code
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
    'projected_expenses_minor',case when ea.expense_sample_count>0 then round(ea.average_monthly_expenses_minor)::bigint else null end,
    'projected_net_minor',case when ea.expense_sample_count>0 then coalesce(r.expected_receivables_minor,0)-round(ea.average_monthly_expenses_minor)::bigint else null end,
    'expense_sample_count',coalesce(ea.expense_sample_count,0)
  ) order by fm.month,c.currency_code),'[]'::jsonb)
  into v_cashflow
  from forecast_months fm cross join currencies c
  left join receipts r on r.month=fm.month and r.currency_code=c.currency_code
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
      'Forecast expenses are a trailing three-calendar-month average; no expense history means projected expense is null.',
      'Bank cash movements include only imported statement transactions.',
      'Tax, foreign-exchange valuation and accounting profit are not inferred by this operational analytics function.'
    )
  );
end;
$function$;

revoke all on function public.global_workspace_nova_analytics(uuid,integer) from public, anon;
grant execute on function public.global_workspace_nova_analytics(uuid,integer) to authenticated, service_role;

commit;
