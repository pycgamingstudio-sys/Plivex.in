-- Main Workspace cash-flow classification and direct cash-flow statement.
begin;

alter table public.accounting_accounts
  add column if not exists cash_flow_activity text not null default 'unclassified';

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.accounting_accounts'::regclass
      and conname='accounting_accounts_cash_flow_activity_check'
  ) then
    alter table public.accounting_accounts
      add constraint accounting_accounts_cash_flow_activity_check
      check (
        cash_flow_activity in ('cash','operating','investing','financing','unclassified')
        and (cash_flow_activity<>'cash' or account_type='asset')
      );
  end if;
end;
$constraint$;

-- Safe defaults for the standard chart; custom accounts remain explicitly unclassified.
update public.accounting_accounts
set cash_flow_activity=case
  when code in ('1000','1010') then 'cash'
  when code in ('3000','3100') then 'financing'
  when code in ('1100','1200','1300','2000','2100','4000','4050','4100','4200','5000','6000','6100','6200') then 'operating'
  else cash_flow_activity
end,
updated_at=now()
where cash_flow_activity='unclassified';

create or replace function public.main_workspace_set_account_cash_flow_activity(
  p_workspace_id text,
  p_account_id uuid,
  p_activity text
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_account public.accounting_accounts%rowtype;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'accountant'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_account_id is null or p_activity is null or p_activity not in ('cash','operating','investing','financing','unclassified') then
    return jsonb_build_object('ok',false,'reason','invalid_cash_flow_classification');
  end if;
  select * into v_account
  from public.accounting_accounts
  where id=p_account_id and workspace_id=p_workspace_id
  for update;
  if not found then return jsonb_build_object('ok',false,'reason','account_not_found'); end if;
  if p_activity='cash' and v_account.account_type<>'asset' then
    return jsonb_build_object('ok',false,'reason','cash_account_must_be_asset'); 
  end if;
  update public.accounting_accounts
  set cash_flow_activity=p_activity,updated_at=now()
  where id=p_account_id and workspace_id=p_workspace_id;
  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'accounting.cash_flow_classification_updated',
    'accounting_account',p_account_id::text,
    jsonb_build_object('account_code',v_account.code,'from',v_account.cash_flow_activity,'to',p_activity)
  );
  return jsonb_build_object('ok',true,'account_id',p_account_id,'cash_flow_activity',p_activity);
end;
$function$;

create or replace function public.main_workspace_cash_flow_statement(
  p_workspace_id text,
  p_from date,
  p_to date
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_currency text;
  v_opening numeric:=0;
  v_closing numeric:=0;
  v_net_cash numeric:=0;
  v_operating numeric:=0;
  v_investing numeric:=0;
  v_financing numeric:=0;
  v_unclassified numeric:=0;
  v_unclassified_count integer:=0;
  v_operating_rows jsonb:='[]'::jsonb;
  v_investing_rows jsonb:='[]'::jsonb;
  v_financing_rows jsonb:='[]'::jsonb;
  v_unclassified_rows jsonb:='[]'::jsonb;
  v_cash_accounts jsonb:='[]'::jsonb;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_from is null or p_to is null or p_to<p_from then
    return jsonb_build_object('ok',false,'reason','invalid_report_range');
  end if;
  select currency_code into v_currency
  from public.workspace_settings where workspace_id=p_workspace_id;
  if v_currency is null then return jsonb_build_object('ok',false,'reason','workspace_not_found'); end if;

  select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name) order by code),'[]'::jsonb)
  into v_cash_accounts
  from public.accounting_accounts
  where workspace_id=p_workspace_id and cash_flow_activity='cash';
  if jsonb_array_length(v_cash_accounts)=0 then
    return jsonb_build_object('ok',false,'reason','cash_accounts_not_configured');
  end if;

  select coalesce(sum(l.debit-l.credit),0)
  into v_opening
  from public.journal_entry_lines l
  join public.journal_entries j on j.workspace_id=l.workspace_id and j.id=l.entry_id
  join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
  where l.workspace_id=p_workspace_id and a.cash_flow_activity='cash'
    and j.status='posted' and j.currency_code=v_currency and j.entry_date<p_from;

  select coalesce(sum(l.debit-l.credit),0)
  into v_net_cash
  from public.journal_entry_lines l
  join public.journal_entries j on j.workspace_id=l.workspace_id and j.id=l.entry_id
  join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
  where l.workspace_id=p_workspace_id and a.cash_flow_activity='cash'
    and j.status='posted' and j.currency_code=v_currency and j.entry_date between p_from and p_to;

  v_closing:=v_opening+v_net_cash;

  with cash_journals as (
    select j.id
    from public.journal_entries j
    join public.journal_entry_lines cash_line on cash_line.workspace_id=j.workspace_id and cash_line.entry_id=j.id
    join public.accounting_accounts cash_account on cash_account.workspace_id=cash_line.workspace_id and cash_account.id=cash_line.account_id
    where j.workspace_id=p_workspace_id
      and j.status='posted' and j.currency_code=v_currency
      and j.entry_date between p_from and p_to
      and cash_account.cash_flow_activity='cash'
    group by j.id
    having sum(abs(cash_line.debit)+abs(cash_line.credit))>0
  ),
  activity_lines as (
    select a.cash_flow_activity,a.code,a.name,
      sum(l.credit-l.debit) as amount,
      sum(abs(l.debit)+abs(l.credit)) as gross_movement
    from public.journal_entry_lines l
    join public.journal_entries j on j.workspace_id=l.workspace_id and j.id=l.entry_id
    join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
    join cash_journals cj on cj.id=j.id
    where l.workspace_id=p_workspace_id
      and j.status='posted' and j.currency_code=v_currency
      and j.entry_date between p_from and p_to
      and a.cash_flow_activity<>'cash'
    group by a.cash_flow_activity,a.code,a.name
  )
  select
    coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'net_cash_flow',amount) order by code)
      filter(where cash_flow_activity='operating'),'[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'net_cash_flow',amount) order by code)
      filter(where cash_flow_activity='investing'),'[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'net_cash_flow',amount) order by code)
      filter(where cash_flow_activity='financing'),'[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'net_cash_flow',amount) order by code)
      filter(where cash_flow_activity='unclassified'),'[]'::jsonb),
    coalesce(sum(amount) filter(where cash_flow_activity='operating'),0),
    coalesce(sum(amount) filter(where cash_flow_activity='investing'),0),
    coalesce(sum(amount) filter(where cash_flow_activity='financing'),0),
    coalesce(sum(amount) filter(where cash_flow_activity='unclassified'),0),
    count(*) filter(where cash_flow_activity='unclassified' and gross_movement>0)
  into v_operating_rows,v_investing_rows,v_financing_rows,v_unclassified_rows,
    v_operating,v_investing,v_financing,v_unclassified,v_unclassified_count
  from activity_lines;

  return jsonb_build_object(
    'ok',true,'from',p_from,'to',p_to,'currency_code',v_currency,
    'opening_cash',v_opening,'closing_cash',v_closing,'net_change_cash',v_net_cash,
    'operating',jsonb_build_object('accounts',v_operating_rows,'net_cash_flow',v_operating),
    'investing',jsonb_build_object('accounts',v_investing_rows,'net_cash_flow',v_investing),
    'financing',jsonb_build_object('accounts',v_financing_rows,'net_cash_flow',v_financing),
    'unclassified',jsonb_build_object('accounts',v_unclassified_rows,'net_cash_flow',v_unclassified),
    'classified_net_change',v_operating+v_investing+v_financing,
    'classification_complete',v_unclassified_count=0,
    'unclassified_account_count',v_unclassified_count,
    'reconciled',abs(v_net_cash-(v_operating+v_investing+v_financing+v_unclassified))<0.0001,
    'cash_accounts',v_cash_accounts
  );
end;
$function$;

-- Keep the account classification available to the existing private chart-account picker.
create or replace function public.main_workspace_list_bank_data(p_workspace_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid();v_accounts jsonb;v_imports jsonb;v_transactions jsonb;v_chart jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden');end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'bank_name',bank_name,'account_name',account_name,'account_last4',account_last4,'currency_code',currency_code,'opening_balance',opening_balance,'chart_account_id',chart_account_id) order by created_at desc),'[]'::jsonb) into v_accounts from public.workspace_bank_accounts where workspace_id=p_workspace_id and is_active;
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'bank_account_id',i.bank_account_id,'statement_start',i.statement_start,'statement_end',i.statement_end,'opening_balance',i.opening_balance,'closing_balance',i.closing_balance,'currency_code',i.currency_code,'status',i.status,'reconciliation_difference',i.reconciliation_difference,'created_at',i.created_at) order by i.created_at desc),'[]'::jsonb) into v_imports from public.bank_statement_imports i where i.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'import_id',x.import_id,'transaction_date',x.transaction_date,'description',x.description,'reference',x.reference,'amount',x.amount,'direction',x.direction,'currency_code',x.currency_code,'category',x.category,'status',x.status,'matched_invoice_id',x.matched_invoice_id,'matched_expense_id',x.matched_expense_id) order by x.transaction_date desc),'[]'::jsonb)
 into v_transactions from (select * from public.bank_statement_transactions where workspace_id=p_workspace_id order by transaction_date desc limit 250) x;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name,'account_type',account_type,'normal_balance',normal_balance,'cash_flow_activity',cash_flow_activity) order by code),'[]'::jsonb) into v_chart from public.accounting_accounts where workspace_id=p_workspace_id and is_active;
 return jsonb_build_object('ok',true,'bank_accounts',v_accounts,'imports',v_imports,'transactions',v_transactions,'chart_accounts',v_chart);
end; $function$;

revoke all on function public.main_workspace_set_account_cash_flow_activity(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_cash_flow_statement(text,date,date) from public,anon;
revoke all on function public.main_workspace_list_bank_data(text) from public,anon;
grant execute on function public.main_workspace_set_account_cash_flow_activity(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_cash_flow_statement(text,date,date) to authenticated;
grant execute on function public.main_workspace_list_bank_data(text) to authenticated;

commit;
