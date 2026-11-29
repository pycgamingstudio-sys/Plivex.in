-- Nova: report actual imported bank-statement cash movements separately from forecasts.
begin;
create or replace function public.main_workspace_actual_cash_movements(p_workspace_id text,p_months integer default 6)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_rows jsonb;
  v_months integer:=greatest(1,least(coalesce(p_months,6),24));
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  with movements as (
    select date_trunc('month',t.transaction_date)::date as month,
      t.currency_code,
      sum(t.amount) filter(where t.direction='credit') as actual_credits,
      sum(t.amount) filter(where t.direction='debit') as actual_debits,
      count(*) as transaction_count,
      count(*) filter(where t.status='matched') as matched_count,
      count(*) filter(where t.status='unmatched') as unmatched_count
    from public.bank_statement_transactions t
    join public.bank_statement_imports i
      on i.workspace_id=t.workspace_id and i.id=t.import_id
    join public.workspace_bank_accounts a
      on a.workspace_id=t.workspace_id and a.id=i.bank_account_id and a.is_active
    where t.workspace_id=p_workspace_id
      and t.status<>'excluded'
      and t.transaction_date >= (date_trunc('month',current_date)-make_interval(months=>v_months-1))::date
      and t.transaction_date < (date_trunc('month',current_date)+interval '1 month')::date
    group by date_trunc('month',t.transaction_date)::date,t.currency_code
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month',month,'currency',currency_code,
    'actual_credits',coalesce(actual_credits,0),
    'actual_debits',coalesce(actual_debits,0),
    'net_movement',coalesce(actual_credits,0)-coalesce(actual_debits,0),
    'transaction_count',transaction_count,
    'matched_count',matched_count,
    'unmatched_count',unmatched_count
  ) order by month,currency_code),'[]'::jsonb)
  into v_rows from movements;
  return jsonb_build_object(
    'ok',true,'movements',v_rows,
    'source','imported bank statement transactions',
    'caveat','Actual recorded statement movements only; this is not a live bank feed or a guarantee of the current bank balance. Excluded rows are omitted. Unmatched rows remain visible and are counted separately.'
  );
end;
$function$;
revoke all on function public.main_workspace_actual_cash_movements(text,integer) from public,anon;
grant execute on function public.main_workspace_actual_cash_movements(text,integer) to authenticated;
commit;
