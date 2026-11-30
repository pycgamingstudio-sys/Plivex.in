-- Part 2: calculate P&L and Balance Sheet in the workspace functional currency.
create or replace function public.main_workspace_financial_statements(
 p_workspace_id text,p_from date,p_to date
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_currency text;
 v_income jsonb;v_expenses jsonb;v_assets jsonb;v_liabilities jsonb;v_equity jsonb;
 v_income_total numeric:=0;v_expense_total numeric:=0;v_assets_total numeric:=0;
 v_liabilities_total numeric:=0;v_equity_total numeric:=0;
 v_profit numeric:=0;v_unclosed_earnings numeric:=0;v_check numeric:=0;
 v_unconverted integer:=0;
begin
 if v_user is null or not public.has_ws_role(
   p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
 ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_from is null or p_to is null or p_to<p_from then
   return jsonb_build_object('ok',false,'reason','invalid_report_range');
 end if;
 select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;
 if v_currency is null then return jsonb_build_object('ok',false,'reason','workspace_not_found'); end if;

 select count(distinct j.id)::integer into v_unconverted
 from public.journal_entries j
 where j.workspace_id=p_workspace_id and j.status='posted'
   and j.entry_date<=p_to and j.currency_code<>v_currency
   and j.fx_snapshot_status<>'captured';

 with balances as (
  select a.id,a.code,a.name,a.account_type,a.normal_balance,
   coalesce(sum(case when j.fx_snapshot_status='captured' then l.debit_functional
                     when j.currency_code=v_currency then l.debit else 0 end),0) debits,
   coalesce(sum(case when j.fx_snapshot_status='captured' then l.credit_functional
                     when j.currency_code=v_currency then l.credit else 0 end),0) credits
  from public.accounting_accounts a
  left join public.journal_entry_lines l
    on l.workspace_id=p_workspace_id and l.account_id=a.id
  left join public.journal_entries j
    on j.workspace_id=l.workspace_id and j.id=l.entry_id
   and j.status='posted' and j.entry_date between p_from and p_to
   and (j.currency_code=v_currency or j.fx_snapshot_status='captured')
  where a.workspace_id=p_workspace_id
    and lower(a.account_type) in ('income','revenue','expense')
  group by a.id,a.code,a.name,a.account_type,a.normal_balance
 )
 select
  coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',
    case when normal_balance='credit' then credits-debits else debits-credits end)
    order by code) filter(where lower(account_type) in ('income','revenue')),'[]'::jsonb),
  coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',
    case when normal_balance='credit' then credits-debits else debits-credits end)
    order by code) filter(where lower(account_type)='expense'),'[]'::jsonb),
  coalesce(sum(case when lower(account_type) in ('income','revenue') then
    case when normal_balance='credit' then credits-debits else debits-credits end else 0 end),0),
  coalesce(sum(case when lower(account_type)='expense' then
    case when normal_balance='debit' then debits-credits else credits-debits end else 0 end),0)
 into v_income,v_expenses,v_income_total,v_expense_total
 from balances;

 with balances as (
  select a.id,a.code,a.name,a.account_type,a.normal_balance,
   coalesce(sum(case when j.fx_snapshot_status='captured' then l.debit_functional
                     when j.currency_code=v_currency then l.debit else 0 end),0) debits,
   coalesce(sum(case when j.fx_snapshot_status='captured' then l.credit_functional
                     when j.currency_code=v_currency then l.credit else 0 end),0) credits
  from public.accounting_accounts a
  left join public.journal_entry_lines l
    on l.workspace_id=p_workspace_id and l.account_id=a.id
  left join public.journal_entries j
    on j.workspace_id=l.workspace_id and j.id=l.entry_id
   and j.status='posted' and j.entry_date<=p_to
   and (j.currency_code=v_currency or j.fx_snapshot_status='captured')
  where a.workspace_id=p_workspace_id
    and lower(a.account_type) in ('asset','liability','equity')
  group by a.id,a.code,a.name,a.account_type,a.normal_balance
 )
 select
  coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',
    case when normal_balance='credit' then credits-debits else debits-credits end)
    order by code) filter(where lower(account_type)='asset'),'[]'::jsonb),
  coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',
    case when normal_balance='credit' then credits-debits else debits-credits end)
    order by code) filter(where lower(account_type)='liability'),'[]'::jsonb),
  coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',
    case when normal_balance='credit' then credits-debits else debits-credits end)
    order by code) filter(where lower(account_type)='equity'),'[]'::jsonb),
  coalesce(sum(case when lower(account_type)='asset' then
    case when normal_balance='credit' then credits-debits else debits-credits end else 0 end),0),
  coalesce(sum(case when lower(account_type)='liability' then
    case when normal_balance='credit' then credits-debits else debits-credits end else 0 end),0),
  coalesce(sum(case when lower(account_type)='equity' then
    case when normal_balance='credit' then credits-debits else debits-credits end else 0 end),0)
 into v_assets,v_liabilities,v_equity,v_assets_total,v_liabilities_total,v_equity_total
 from balances;

 select
  coalesce(sum(case when lower(a.account_type) in ('income','revenue') then
   case when a.normal_balance='credit' then
     (case when j.fx_snapshot_status='captured' then l.credit_functional-l.debit_functional
           when j.currency_code=v_currency then l.credit-l.debit else 0 end)
    else (case when j.fx_snapshot_status='captured' then l.debit_functional-l.credit_functional
               when j.currency_code=v_currency then l.debit-l.credit else 0 end) end
   else 0 end),0)
  - coalesce(sum(case when lower(a.account_type)='expense' then
   case when a.normal_balance='debit' then
     (case when j.fx_snapshot_status='captured' then l.debit_functional-l.credit_functional
           when j.currency_code=v_currency then l.debit-l.credit else 0 end)
    else (case when j.fx_snapshot_status='captured' then l.credit_functional-l.debit_functional
               when j.currency_code=v_currency then l.credit-l.debit else 0 end) end
   else 0 end),0)
 into v_unclosed_earnings
 from public.accounting_accounts a
 join public.journal_entry_lines l on l.workspace_id=p_workspace_id and l.account_id=a.id
 join public.journal_entries j on j.workspace_id=l.workspace_id and j.id=l.entry_id
 where a.workspace_id=p_workspace_id and lower(a.account_type) in ('income','revenue','expense')
   and j.status='posted' and j.entry_date<=p_to
   and (j.currency_code=v_currency or j.fx_snapshot_status='captured');

 v_profit:=v_income_total-v_expense_total;
 v_check:=v_assets_total-(v_liabilities_total+v_equity_total+v_unclosed_earnings);
 return jsonb_build_object(
  'ok',true,'from',p_from,'to',p_to,'currency_code',v_currency,
  'functional_currency_code',v_currency,'unconverted_foreign_entries',v_unconverted,
  'profit_loss',jsonb_build_object('income',v_income,'expenses',v_expenses,
    'income_total',v_income_total,'expense_total',v_expense_total,'net_profit',v_profit),
  'balance_sheet',jsonb_build_object('assets',v_assets,'liabilities',v_liabilities,'equity',v_equity,
    'current_period_profit',v_profit,'unclosed_earnings',v_unclosed_earnings,
    'asset_total',v_assets_total,'liability_total',v_liabilities_total,'equity_total',v_equity_total,
    'total_equity_and_liabilities',v_liabilities_total+v_equity_total+v_unclosed_earnings,
    'balance_check',v_check,'balanced',abs(v_check)<0.0001)
 );
end;
$function$;

revoke all on function public.main_workspace_financial_statements(text,date,date) from public,anon;
grant execute on function public.main_workspace_financial_statements(text,date,date) to authenticated;
