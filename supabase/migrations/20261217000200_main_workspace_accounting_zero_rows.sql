begin;

create or replace function public.main_workspace_accounting_summary_with_zero_rows(
  p_workspace_id text,
  p_from date,
  p_to date,
  p_include_zero boolean default false
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid := auth.uid();
  v_currency text;
  v_currencies text[];
  v_result jsonb;
  v_zero_trial jsonb := '[]'::jsonb;
  v_zero_income jsonb := '[]'::jsonb;
  v_zero_balance jsonb := '[]'::jsonb;
  v_zero_cash jsonb := '[]'::jsonb;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  v_result := public.main_workspace_accounting_summary(p_workspace_id,p_from,p_to);
  if v_result->>'ok' is distinct from 'true' then
    return v_result;
  end if;
  if not coalesce(p_include_zero,false) then
    return v_result;
  end if;

  select upper(currency_code) into v_currency
    from public.workspace_settings where workspace_id=p_workspace_id;
  if v_currency is null or v_currency !~ '^[A-Z]{3}

  v_result := jsonb_set(v_result,'{trial_balance}',coalesce(v_result->'trial_balance','[]'::jsonb)||v_zero_trial,true);
  v_result := jsonb_set(v_result,'{income_statement}',coalesce(v_result->'income_statement','[]'::jsonb)||v_zero_income,true);
  v_result := jsonb_set(v_result,'{balance_sheet}',coalesce(v_result->'balance_sheet','[]'::jsonb)||v_zero_balance,true);
  v_result := jsonb_set(v_result,'{cash_bank_movement}',coalesce(v_result->'cash_bank_movement','[]'::jsonb)||v_zero_cash,true);
  return v_result;
end;
$function$;

revoke all on function public.main_workspace_accounting_summary_with_zero_rows(text,date,date,boolean) from public,anon;
grant execute on function public.main_workspace_accounting_summary_with_zero_rows(text,date,date,boolean) to authenticated;

commit;
 then
    return jsonb_build_object('ok',false,'reason','workspace_currency_unavailable');
  end if;

  select array_agg(currency_code order by currency_code) into v_currencies
  from (
    select v_currency as currency_code
    union
    select distinct j.currency_code
    from public.journal_entries j
    where j.workspace_id=p_workspace_id and j.status='posted' and j.entry_date<=p_to
  ) currencies;

  select coalesce(jsonb_agg(jsonb_build_object(
    'account_id',a.id,'code',a.code,'name',a.name,
    'account_type',a.account_type,'normal_balance',a.normal_balance,
    'currency_code',c.currency_code,'debit_total',0,'credit_total',0,
    'debit_balance',0,'credit_balance',0
  ) order by c.currency_code,a.code),'[]'::jsonb)
  into v_zero_trial
  from public.accounting_accounts a
  cross join unnest(v_currencies) as c(currency_code)
  where a.workspace_id=p_workspace_id
    and not exists (
      select 1 from jsonb_array_elements(coalesce(v_result->'trial_balance','[]'::jsonb)) as row_value(value)
      where row_value.value->>'account_id'=a.id::text
        and row_value.value->>'currency_code'=c.currency_code
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency_code',c.currency_code,'revenue',0,'expenses',0,'net_profit',0
  ) order by c.currency_code),'[]'::jsonb)
  into v_zero_income
  from unnest(v_currencies) as c(currency_code)
  where not exists (
    select 1 from jsonb_array_elements(coalesce(v_result->'income_statement','[]'::jsonb)) as row_value(value)
    where row_value.value->>'currency_code'=c.currency_code
  );

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency_code',c.currency_code,'assets',0,'liabilities',0,'equity',0,
    'current_earnings',0,'total_equity',0,'balance_difference',0
  ) order by c.currency_code),'[]'::jsonb)
  into v_zero_balance
  from unnest(v_currencies) as c(currency_code)
  where not exists (
    select 1 from jsonb_array_elements(coalesce(v_result->'balance_sheet','[]'::jsonb)) as row_value(value)
    where row_value.value->>'currency_code'=c.currency_code
  );

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency_code',c.currency_code,'cash_bank_increase',0
  ) order by c.currency_code),'[]'::jsonb)
  into v_zero_cash
  from unnest(v_currencies) as c(currency_code)
  where not exists (
    select 1 from jsonb_array_elements(coalesce(v_result->'cash_bank_movement','[]'::jsonb)) as row_value(value)
    where row_value.value->>'currency_code'=c.currency_code
  );

  v_result := jsonb_set(v_result,'{trial_balance}',coalesce(v_result->'trial_balance','[]'::jsonb)||v_zero_trial,true);
  v_result := jsonb_set(v_result,'{income_statement}',coalesce(v_result->'income_statement','[]'::jsonb)||v_zero_income,true);
  v_result := jsonb_set(v_result,'{balance_sheet}',coalesce(v_result->'balance_sheet','[]'::jsonb)||v_zero_balance,true);
  v_result := jsonb_set(v_result,'{cash_bank_movement}',coalesce(v_result->'cash_bank_movement','[]'::jsonb)||v_zero_cash,true);
  return v_result;
end;
$function$;

revoke all on function public.main_workspace_accounting_summary_with_zero_rows(text,date,date,boolean) from public,anon;
grant execute on function public.main_workspace_accounting_summary_with_zero_rows(text,date,date,boolean) to authenticated;

commit;
