-- Part 2: journal reversal workflow and functional-currency reporting RPCs.
begin;

alter table public.journal_entries
  add column if not exists reversal_of_entry_id uuid,
  add column if not exists reversal_reason text;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='journal_entries_reversal_of_fk') then
    alter table public.journal_entries add constraint journal_entries_reversal_of_fk
      foreign key(workspace_id,reversal_of_entry_id)
      references public.journal_entries(workspace_id,id) on delete restrict;
  end if;
  if not exists(select 1 from pg_constraint where conname='journal_entries_reversal_reason_check') then
    alter table public.journal_entries add constraint journal_entries_reversal_reason_check
      check(reversal_reason is null or length(btrim(reversal_reason)) between 5 and 500);
  end if;
end
$constraints$;
create unique index if not exists journal_entries_one_reversal_per_original_uidx
  on public.journal_entries(workspace_id,reversal_of_entry_id)
  where reversal_of_entry_id is not null;

create or replace function public.main_workspace_reverse_journal_entry(
  p_workspace_id text,p_entry_id uuid,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_original public.journal_entries%rowtype;
  v_existing public.journal_entries%rowtype;
  v_reversal_id uuid;
  v_number text;
  v_fingerprint text;
  v_post_result jsonb;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_entry_id is null or p_idempotency_key is null
     or length(btrim(coalesce(p_reason,''))) not between 5 and 500 then
    return jsonb_build_object('ok',false,'reason','invalid_reversal_request');
  end if;

  select * into v_original from public.journal_entries
  where workspace_id=p_workspace_id and id=p_entry_id for update;
  if not found or v_original.status<>'posted' then
    return jsonb_build_object('ok',false,'reason','posted_journal_not_found');
  end if;
  if v_original.fx_snapshot_status<>'captured'
     or v_original.functional_currency_code is null then
    return jsonb_build_object('ok',false,'reason','original_journal_missing_functional_currency_snapshot');
  end if;

  v_fingerprint:=md5(jsonb_build_object('entry_id',p_entry_id,'reason',btrim(p_reason))::text);
  select * into v_existing from public.journal_entries
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'reversal_entry_id',v_existing.id);
  end if;

  select * into v_existing from public.journal_entries
  where workspace_id=p_workspace_id and reversal_of_entry_id=p_entry_id;
  if found then
    return jsonb_build_object('ok',true,'duplicate',true,'reversal_entry_id',v_existing.id);
  end if;

  v_number:='REV-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,20));
  insert into public.journal_entries(
    workspace_id,entry_number,entry_date,description,currency_code,
    source_type,source_id,status,idempotency_key,request_fingerprint,
    created_by,reversal_of_entry_id,reversal_reason
  ) values(
    p_workspace_id,v_number,current_date,
    left('Reversal of '||v_original.entry_number||': '||btrim(p_reason),300),
    v_original.functional_currency_code,
    'journal_reversal',v_original.id::text,'draft',p_idempotency_key,v_fingerprint,
    v_user,v_original.id,left(btrim(p_reason),500)
  ) returning id into v_reversal_id;

  insert into public.journal_entry_lines(
    workspace_id,entry_id,account_id,debit,credit,memo
  )
  select p_workspace_id,v_reversal_id,l.account_id,
         coalesce(l.credit_functional,0),coalesce(l.debit_functional,0),
         left('Reversal of '||coalesce(l.memo,v_original.entry_number),300)
  from public.journal_entry_lines l
  where l.workspace_id=p_workspace_id and l.entry_id=v_original.id;

  v_post_result:=public.main_workspace_post_journal_entry(p_workspace_id,v_reversal_id);
  if coalesce((v_post_result->>'ok')::boolean,false)=false then
    raise exception using errcode='23514',message='journal_reversal_post_failed',
      detail=coalesce(v_post_result->>'reason','unknown');
  end if;

  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values(
    p_workspace_id,v_user,'accounting.journal_reversed','journal_entry',
    v_original.id::text,
    jsonb_build_object('reversal_entry_id',v_reversal_id,'reason',btrim(p_reason),
      'original_entry_number',v_original.entry_number)
  );

  return jsonb_build_object('ok',true,'duplicate',false,'reversal_entry_id',v_reversal_id,
    'original_entry_id',v_original.id,'functional_currency_code',v_original.functional_currency_code);
exception when unique_violation then
  select * into v_existing from public.journal_entries
  where workspace_id=p_workspace_id and reversal_of_entry_id=p_entry_id;
  if found then return jsonb_build_object('ok',true,'duplicate',true,'reversal_entry_id',v_existing.id); end if;
  return jsonb_build_object('ok',false,'reason','reversal_conflict');
end;
$function$;

create or replace function public.main_workspace_trial_balance(
  p_workspace_id text,p_period_start date,p_period_end date
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_currency text;
  v_rows jsonb;
  v_account jsonb;
  v_unconverted integer;
  v_total_debits numeric;
  v_total_credits numeric;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_period_start is null or p_period_end is null or p_period_start>p_period_end then
    return jsonb_build_object('ok',false,'reason','invalid_reporting_period');
  end if;
  select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;
  if v_currency is null then return jsonb_build_object('ok',false,'reason','functional_currency_missing'); end if;

  select count(distinct e.id)::integer into v_unconverted
  from public.journal_entries e
  where e.workspace_id=p_workspace_id and e.status='posted'
    and e.entry_date between p_period_start and p_period_end
    and e.currency_code<>v_currency and e.fx_snapshot_status<>'captured';

  with mapped as (
    select l.account_id,e.entry_date,
      case when e.fx_snapshot_status='captured' then l.debit_functional
           when e.currency_code=v_currency then l.debit else null end as debit_functional,
      case when e.fx_snapshot_status='captured' then l.credit_functional
           when e.currency_code=v_currency then l.credit else null end as credit_functional
    from public.journal_entries e
    join public.journal_entry_lines l on l.workspace_id=e.workspace_id and l.entry_id=e.id
    where e.workspace_id=p_workspace_id and e.status='posted'
      and e.entry_date<=p_period_end
  ), balances as (
    select a.id account_id,a.code,a.name,a.account_type,a.normal_balance,
      coalesce(sum(m.debit_functional) filter(where m.entry_date<p_period_start),0) opening_debit,
      coalesce(sum(m.credit_functional) filter(where m.entry_date<p_period_start),0) opening_credit,
      coalesce(sum(m.debit_functional) filter(where m.entry_date between p_period_start and p_period_end),0) period_debit,
      coalesce(sum(m.credit_functional) filter(where m.entry_date between p_period_start and p_period_end),0) period_credit
    from public.accounting_accounts a
    left join mapped m on m.account_id=a.id
    where a.workspace_id=p_workspace_id and a.is_active=true
    group by a.id,a.code,a.name,a.account_type,a.normal_balance
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'account_id',account_id,'code',code,'name',name,'account_type',account_type,
      'normal_balance',normal_balance,'opening_debit',opening_debit,'opening_credit',opening_credit,
      'period_debit',period_debit,'period_credit',period_credit,
      'closing_debit',opening_debit+period_debit,'closing_credit',opening_credit+period_credit
    ) order by code),'[]'::jsonb),
    coalesce(sum(period_debit),0),coalesce(sum(period_credit),0)
  into v_rows,v_total_debits,v_total_credits
  from balances
  where opening_debit<>0 or opening_credit<>0 or period_debit<>0 or period_credit<>0;

  return jsonb_build_object(
    'ok',true,'functional_currency_code',v_currency,'period_start',p_period_start,
    'period_end',p_period_end,'accounts',v_rows,'period_debits',v_total_debits,
    'period_credits',v_total_credits,'balanced',v_total_debits=v_total_credits,
    'unconverted_foreign_entries',v_unconverted
  );
end;
$function$;

create or replace function public.main_workspace_general_ledger(
  p_workspace_id text,p_account_id uuid,p_period_start date,p_period_end date
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_currency text;
  v_opening numeric;
  v_account jsonb;
  v_rows jsonb;
  v_unconverted integer;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_account_id is null or p_period_start is null or p_period_end is null or p_period_start>p_period_end
     or not exists(select 1 from public.accounting_accounts where workspace_id=p_workspace_id and id=p_account_id) then
    return jsonb_build_object('ok',false,'reason','invalid_ledger_request');
  end if;
  select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;

  select coalesce(sum(
    case when e.fx_snapshot_status='captured' then l.debit_functional-l.credit_functional
         when e.currency_code=v_currency then l.debit-l.credit else 0 end
  ),0) into v_opening
  from public.journal_entries e
  join public.journal_entry_lines l on l.workspace_id=e.workspace_id and l.entry_id=e.id
  where e.workspace_id=p_workspace_id and e.status='posted'
    and l.account_id=p_account_id and e.entry_date<p_period_start;

  select count(distinct e.id)::integer into v_unconverted
  from public.journal_entries e join public.journal_entry_lines l
    on l.workspace_id=e.workspace_id and l.entry_id=e.id
  where e.workspace_id=p_workspace_id and e.status='posted'
    and l.account_id=p_account_id and e.entry_date between p_period_start and p_period_end
    and e.currency_code<>v_currency and e.fx_snapshot_status<>'captured';

  with ledger as (
    select e.id,e.entry_number,e.entry_date,e.description,e.currency_code,e.source_type,e.source_id,
      e.functional_currency_code,e.fx_rate_used,e.fx_rate_source,e.fx_rate_effective_date,
      l.id line_id,l.memo,
      case when e.fx_snapshot_status='captured' then l.debit_functional
           when e.currency_code=v_currency then l.debit else null end debit_functional,
      case when e.fx_snapshot_status='captured' then l.credit_functional
           when e.currency_code=v_currency then l.credit else null end credit_functional,
      e.posted_at
    from public.journal_entries e
    join public.journal_entry_lines l on l.workspace_id=e.workspace_id and l.entry_id=e.id
    where e.workspace_id=p_workspace_id and e.status='posted'
      and l.account_id=p_account_id and e.entry_date between p_period_start and p_period_end
      and (e.fx_snapshot_status='captured' or e.currency_code=v_currency)
  ), running as (
    select *,v_opening+sum(coalesce(debit_functional,0)-coalesce(credit_functional,0))
      over(order by entry_date,entry_number,line_id rows unbounded preceding) running_balance
    from ledger
  )
  select jsonb_build_object('id',a.id,'code',a.code,'name',a.name) into v_account
  from public.accounting_accounts a where a.workspace_id=p_workspace_id and a.id=p_account_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'entry_id',id,'journal_entry_id',id,'entry_number',entry_number,'entry_date',entry_date,
    'description',description,'source_type',source_type,'source_id',source_id,
    'transaction_currency',currency_code,'functional_currency',v_currency,
    'fx_rate_used',fx_rate_used,'fx_rate_source',fx_rate_source,
    'fx_rate_effective_date',fx_rate_effective_date,'memo',memo,
    'debit',debit_functional,'credit',credit_functional,
    'running_balance',running_balance,'posted_at',posted_at
  ) order by entry_date,entry_number,line_id),'[]'::jsonb)
  into v_rows from running;

  return jsonb_build_object('ok',true,'account',v_account,'currency_code',v_currency,
    'functional_currency_code',v_currency,'opening_balance',v_opening,'entries',v_rows,
    'unconverted_foreign_entries',v_unconverted);
end;
$function$;

revoke all on function public.main_workspace_reverse_journal_entry(text,uuid,text,uuid) from public,anon;
revoke all on function public.main_workspace_trial_balance(text,date,date) from public,anon;
revoke all on function public.main_workspace_general_ledger(text,uuid,date,date) from public,anon;
grant execute on function public.main_workspace_reverse_journal_entry(text,uuid,text,uuid) to authenticated;
grant execute on function public.main_workspace_trial_balance(text,date,date) to authenticated;
grant execute on function public.main_workspace_general_ledger(text,uuid,date,date) to authenticated;

commit;
