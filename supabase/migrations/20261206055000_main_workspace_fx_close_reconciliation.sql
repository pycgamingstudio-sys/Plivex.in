begin;

create function public.main_workspace_fx_close_review(
  p_workspace_id text,p_from date,p_through date
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_ledger uuid;
  v_rows jsonb;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role,'manager'::app_role])
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_actor,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_from is null or p_through is null or not isfinite(p_from) or not isfinite(p_through)
    or p_through<p_from or p_through-p_from>3660 then return jsonb_build_object('ok',false,'reason','invalid_close_period'); end if;
  select legacy_global_workspace_id into v_ledger from public.workspace_settings where workspace_id=p_workspace_id;
  if v_ledger is null then return jsonb_build_object('ok',true,'available',false,'currencies','[]'::jsonb); end if;

  -- Liabilities gain value when they are settled for less than their carrying amount.
  -- The immutable payment/revaluation references let the period reconcile without
  -- recomputing historical entries using a rate that could have changed later.
  with foreign_bills as materialized (
    select id,base_currency_code from global.purchase_bills
    where workspace_id=v_ledger and currency_code<>base_currency_code
  ), expected as (
    select 'purchase_payment' as source_type,p.id as source_id,p.payment_date as event_date,
      b.base_currency_code as currency,p.base_liability_settled_minor-p.base_amount_minor as gain_minor
    from global.purchase_bill_payments p join foreign_bills b on b.id=p.purchase_bill_id
    where p.workspace_id=v_ledger and p.payment_date between p_from and p_through
    union all
    select 'fx_revaluation',r.id,r.revaluation_date,b.base_currency_code,
      r.previous_base_outstanding_minor-r.new_base_outstanding_minor
    from global.purchase_fx_revaluations r join foreign_bills b on b.id=r.purchase_bill_id
    where r.workspace_id=v_ledger and r.revaluation_date between p_from and p_through
  ), posted as (
    select e.source_type,e.source_id,e.currency,j.id as journal_id,
      coalesce(sum(case when a.code in ('4200','6200') then l.credit_minor-l.debit_minor else 0 end),0) as gain_minor
    from expected e
    join global.journal_entries j on j.workspace_id=v_ledger and j.source_type=e.source_type and j.source_id=e.source_id
      and j.status='posted' and j.currency_code=e.currency and j.entry_date=e.event_date
    join global.journal_entry_lines l on l.workspace_id=j.workspace_id and l.journal_entry_id=j.id
    join global.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
    group by e.source_type,e.source_id,e.currency,j.id
  ), reviewed as (
    select e.*,coalesce(sum(p.gain_minor),0) as posted_minor,count(p.journal_id) as journal_count
    from expected e left join posted p using(source_type,source_id,currency)
    group by e.source_type,e.source_id,e.event_date,e.currency,e.gain_minor
  ), currencies as (
    select currency,
      coalesce(sum(gain_minor) filter (where source_type='purchase_payment'),0)::text as realized_expected_minor,
      coalesce(sum(posted_minor) filter (where source_type='purchase_payment'),0)::text as realized_posted_minor,
      coalesce(sum(gain_minor) filter (where source_type='fx_revaluation'),0)::text as unrealized_expected_minor,
      coalesce(sum(posted_minor) filter (where source_type='fx_revaluation'),0)::text as unrealized_posted_minor,
      count(*) filter (where gain_minor<>posted_minor or journal_count>1
        or (gain_minor<>0 and journal_count<>1) or (source_type='purchase_payment' and journal_count<>1)) as differences,
      coalesce(jsonb_agg(jsonb_build_object('source_type',source_type,'source_id',source_id,'date',event_date,
        'expected_minor',gain_minor::text,'posted_minor',posted_minor::text,'journal_count',journal_count)
        order by event_date,source_id) filter (where gain_minor<>posted_minor or journal_count>1
        or (gain_minor<>0 and journal_count<>1) or (source_type='purchase_payment' and journal_count<>1)),'[]') as exceptions
    from reviewed group by currency
  )
  select coalesce(jsonb_agg(to_jsonb(c) order by c.currency),'[]') into v_rows from currencies c;
  return jsonb_build_object('ok',true,'available',true,'currencies',v_rows);
end;
$$;
revoke all on function public.main_workspace_fx_close_review(text,date,date) from public,anon;
grant execute on function public.main_workspace_fx_close_review(text,date,date) to authenticated;

commit;
