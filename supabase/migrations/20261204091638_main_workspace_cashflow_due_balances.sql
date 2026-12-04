-- Cash projections use net open balances and full prior calendar months.
begin;

create or replace function public.main_workspace_cashflow_forecast(p_workspace_id text)
returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,public,global
as $function$
declare
  v_user uuid:=auth.uid();
  v_workspace uuid;
  v_global_role text;
  v_public_access boolean;
  v_global_access boolean;
  v_month date:=date_trunc('month',current_date)::date;
  v_limit date:=(v_month+interval '3 months')::date;
  v_history_start date:=(v_month-interval '3 months')::date;
  v_rows jsonb;
begin
  if v_user is null or p_workspace_id is null then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  if p_workspace_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    v_workspace:=p_workspace_id::uuid;
    select wm.role::text into v_global_role
    from global.workspace_members wm
    where wm.workspace_id=v_workspace and wm.user_id=v_user and wm.status='active';
  end if;
  v_global_access:=coalesce(v_global_role in ('owner','admin','manager','accountant'),false);
  v_public_access:=coalesce(public.has_ws_role(
    p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]
  ),false);
  if (v_global_role is not null and not v_global_access) or not (v_global_access or v_public_access) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  with months as (
    select (v_month+make_interval(months=>n))::date as month
    from generate_series(0,2) as g(n)
  ), issued_notes as (
    select n.invoice_id,
      sum(case n.note_type when 'credit' then -n.total_minor::numeric else n.total_minor::numeric end) as adjustment
    from global.credit_debit_notes n
    where v_global_access and n.workspace_id=v_workspace and n.status='issued'
    group by n.invoice_id
  ), issued_global_invoices as (
    select i.id,i.currency_code as currency,
      coalesce(i.due_date,i.issue_date+30) as due_date,
      greatest(0,i.total_minor::numeric-i.amount_paid_minor+coalesce(i.amount_refunded_minor,0)+coalesce(n.adjustment,0))/100 as amount
    from global.invoices i
    left join issued_notes n on n.invoice_id=i.id
    where v_global_access and i.workspace_id=v_workspace and i.issue_date<=current_date
      and lower(coalesce(i.status,'')) not in ('draft','cancelled','canceled','void','written_off')
  ), invoice_sources as (
    select currency,due_date,amount from issued_global_invoices
    union all
    select upper(i.currency),coalesce(i.due_date,i.issue_date+30),greatest(0,i.total)
    from public.invoices i
    where v_public_access and i.workspace_id=p_workspace_id and i.issue_date<=current_date
      and not i.is_draft and lower(coalesce(i.status,'')) not in ('draft','cancelled','canceled','void','paid','written_off')
      and not exists (select 1 from issued_global_invoices g where g.id=i.id)
  ), receipts as (
    select date_trunc('month',greatest(due_date,current_date))::date as month,currency,sum(amount) as amount
    from invoice_sources where amount>0 and due_date<v_limit
    group by 1,2
  ), payables as (
    select date_trunc('month',greatest(coalesce(b.due_date,b.purchase_date+30),current_date))::date as month,
      b.currency_code as currency,sum(b.total_minor::numeric-b.amount_paid_minor)/100 as amount
    from global.purchase_bills b
    where v_global_access and b.workspace_id=v_workspace and b.purchase_date<=current_date
      and b.status in ('posted','partially_paid') and b.total_minor>b.amount_paid_minor
      and coalesce(b.due_date,b.purchase_date+30)<v_limit
    group by 1,2
  ), global_history as (
    select id,transaction_currency_code as currency,
      transaction_amount_minor::numeric /
        case when transaction_currency_code in ('JPY','KRW') then 1
             when transaction_currency_code in ('BHD','JOD','KWD','OMR') then 1000 else 100 end as amount
    from global.expenses
    where v_global_access and workspace_id=v_workspace and expense_date>=v_history_start and expense_date<v_month
  ), expense_history as (
    select currency,amount from global_history
    union all
    select upper(e.currency_code),e.amount
    from public.expenses e
    where v_public_access and e.workspace_id=p_workspace_id and e.date>=v_history_start and e.date<v_month
      and lower(coalesce(e.status,'')) not in ('draft','cancelled','canceled','void')
      and not exists (select 1 from global_history g where g.id=e.id)
  ), expense_average as (
    select currency,round(sum(amount)/3,
      case when currency in ('JPY','KRW') then 0
           when currency in ('BHD','JOD','KWD','OMR') then 3 else 2 end
    ) as amount,count(*) as records
    from expense_history group by currency
  ), currencies as (
    select currency from receipts
    union select currency from payables
    union select currency from expense_average
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month',m.month,'currency',c.currency,
    'expected_receivables',coalesce(r.amount,0),
    'expected_payables',coalesce(p.amount,0),
    'projected_expenses',e.amount,
    'projected_net',coalesce(r.amount,0)-coalesce(p.amount,0)-e.amount,
    'expense_sample_count',coalesce(e.records,0)
  ) order by m.month,c.currency),'[]'::jsonb)
  into v_rows
  from months m cross join currencies c
  left join receipts r on r.month=m.month and r.currency=c.currency
  left join payables p on p.month=m.month and p.currency=c.currency
  left join expense_average e on e.currency=c.currency
  where c.currency ~ '^[A-Z]{3}$';

  return jsonb_build_object('ok',true,'forecast',v_rows,'method',
    'Open receivables and supplier bills by due month, with overdue balances in the current month and a 30-day assumption for missing due dates. Expenses use three complete calendar months. No expense history leaves projected expenses and net unavailable.');
end;
$function$;

revoke all on function public.main_workspace_cashflow_forecast(text) from public,anon;
grant execute on function public.main_workspace_cashflow_forecast(text) to authenticated;

commit;
