create or replace function public.get_nova_overview(p_workspace_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_currency text;
  v_can_invoices boolean;
  v_can_expenses boolean;
  v_can_stock boolean;
  v_sales numeric;
  v_pending bigint;
  v_overdue bigint;
  v_expenses numeric;
  v_low_stock bigint;
  v_daily jsonb;
begin
  if p_workspace_id is null or not public.has_ws_role(
    p_workspace_id,
    array['admin','manager','employee','accountant','storekeeper']::public.app_role[]
  ) then
    raise exception 'Workspace membership could not be verified';
  end if;

  select coalesce(currency_code, 'INR') into v_currency
  from public.workspace_settings where workspace_id = p_workspace_id limit 1;
  if v_currency is null then raise exception 'Workspace settings are unavailable'; end if;

  v_can_invoices := public.has_ws_role(p_workspace_id, array['admin','manager','employee','accountant']::public.app_role[]);
  v_can_expenses := public.has_ws_role(p_workspace_id, array['admin','manager','accountant']::public.app_role[]);
  v_can_stock := public.has_ws_role(p_workspace_id, array['admin','manager','storekeeper']::public.app_role[]);

  if v_can_invoices then
    select
      coalesce(sum(total) filter (where issue_date >= date_trunc('month', current_date)::date and lower(coalesce(status,'')) not in ('cancelled','void','written_off')), 0),
      count(*) filter (where lower(coalesce(status,'')) not in ('paid','cancelled','void','written_off')),
      count(*) filter (where lower(coalesce(status,'')) not in ('paid','cancelled','void','written_off') and due_date < current_date)
    into v_sales, v_pending, v_overdue
    from public.invoices
    where workspace_id = p_workspace_id and coalesce(is_draft,false) = false
      and (currency is null or currency = v_currency);

    select coalesce(jsonb_agg(jsonb_build_object('day', d.day::text, 'total', coalesce(x.total,0)) order by d.day), '[]'::jsonb)
    into v_daily
    from generate_series(current_date - 6, current_date, interval '1 day') as d(day)
    left join (
      select issue_date, sum(total) as total from public.invoices
      where workspace_id = p_workspace_id and coalesce(is_draft,false) = false
        and (currency is null or currency = v_currency)
        and lower(coalesce(status,'')) not in ('cancelled','void','written_off')
        and issue_date >= current_date - 6 and issue_date <= current_date
      group by issue_date
    ) x on x.issue_date = d.day::date;
  else
    v_sales := null; v_pending := null; v_overdue := null; v_daily := null;
  end if;

  if v_can_expenses then
    select coalesce(sum(amount),0) into v_expenses from public.expenses
    where workspace_id = p_workspace_id and date >= date_trunc('month', current_date)::date
      and (currency_code is null or currency_code = v_currency);
  else v_expenses := null; end if;

  if v_can_stock then
    select count(*) into v_low_stock from public.stock
    where workspace_id = p_workspace_id and coalesce(low_stock,5) > 0 and quantity <= coalesce(low_stock,5);
  else v_low_stock := null; end if;

  return jsonb_build_object(
    'currency_code',v_currency,'sales_this_month',v_sales,'pending_invoice_count',v_pending,
    'overdue_invoice_count',v_overdue,'expenses_this_month',v_expenses,'low_stock_count',v_low_stock,
    'daily_sales',v_daily,
    'access',jsonb_build_object('invoices',v_can_invoices,'expenses',v_can_expenses,'stock',v_can_stock)
  );
end;
$$;
revoke all on function public.get_nova_overview(text) from public;
revoke all on function public.get_nova_overview(text) from anon;
grant execute on function public.get_nova_overview(text) to authenticated;
