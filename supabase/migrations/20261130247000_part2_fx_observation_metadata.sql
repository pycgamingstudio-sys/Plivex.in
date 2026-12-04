-- Part 2: record FX observation timestamps and rate purpose at recognition.
begin;

alter table public.workspace_fx_rates
  add column if not exists rate_type text not null default 'manual',
  add column if not exists observed_at timestamptz not null default now();
do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='workspace_fx_rates_rate_type_check') then
    alter table public.workspace_fx_rates add constraint workspace_fx_rates_rate_type_check
      check(rate_type in ('manual','spot','invoice','settlement','period_end'));
  end if;
end
$constraints$;

alter table public.journal_entries
  add column if not exists fx_rate_type text,
  add column if not exists fx_rate_observed_at timestamptz;
alter table public.invoices
  add column if not exists fx_rate_type text,
  add column if not exists fx_rate_observed_at timestamptz;

create or replace function public.main_workspace_save_fx_rate(
  p_workspace_id text,p_from_currency text,p_to_currency text,p_rate numeric,
  p_effective_date date,p_source text default 'manual'
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_id uuid;v_existing public.workspace_fx_rates%rowtype;
  v_source text:=left(coalesce(nullif(btrim(p_source),''),'manual'),80);
  v_rate_type text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_from_currency is null or p_to_currency is null
     or p_from_currency !~ '^[A-Z]{3}$' or p_to_currency !~ '^[A-Z]{3}$'
     or p_from_currency=p_to_currency or p_rate is null or p_rate<=0
     or p_effective_date is null or length(coalesce(p_source,''))>80 then
    return jsonb_build_object('ok',false,'reason','invalid_fx_rate');
  end if;
  v_rate_type:=case when lower(v_source)='manual' then 'manual' else 'spot' end;
  insert into public.workspace_fx_rates(
    workspace_id,from_currency,to_currency,rate,effective_date,source,rate_type,observed_at,created_by
  ) values (
    p_workspace_id,p_from_currency,p_to_currency,p_rate,p_effective_date,
    v_source,v_rate_type,now(),v_user
  )
  on conflict(workspace_id,from_currency,to_currency,effective_date) do nothing
  returning id into v_id;

  if v_id is null then
    select * into v_existing from public.workspace_fx_rates
    where workspace_id=p_workspace_id and from_currency=p_from_currency
      and to_currency=p_to_currency and effective_date=p_effective_date;
    if v_existing.rate<>p_rate or v_existing.source<>v_source or v_existing.rate_type<>v_rate_type then
      return jsonb_build_object('ok',false,'reason','fx_rate_immutable_use_new_effective_date');
    end if;
    return jsonb_build_object('ok',true,'rate_id',v_existing.id,'duplicate',true);
  end if;

  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'fx.rate_saved','fx_rate',v_id::text,
    jsonb_build_object('from',p_from_currency,'to',p_to_currency,'rate',p_rate,
      'date',p_effective_date,'source',v_source,'rate_type',v_rate_type)
  );
  return jsonb_build_object('ok',true,'rate_id',v_id,'duplicate',false);
end;
$function$;
revoke all on function public.main_workspace_save_fx_rate(text,text,text,numeric,date,text) from public,anon;
grant execute on function public.main_workspace_save_fx_rate(text,text,text,numeric,date,text) to authenticated;

create or replace function public.capture_main_workspace_journal_fx_snapshot()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_functional_currency text;v_rate numeric(20,10);v_source text;
  v_rate_date date;v_rate_type text;v_observed_at timestamptz;
begin
  if new.status<>'posted' then return new; end if;
  if tg_op='UPDATE' and old.status='posted' then return new; end if;
  select currency_code into v_functional_currency from public.workspace_settings
  where workspace_id=new.workspace_id;
  if v_functional_currency is null or v_functional_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode='23514',message='workspace_functional_currency_missing';
  end if;
  if new.currency_code=v_functional_currency then
    v_rate:=1;v_source:='identity';v_rate_date:=new.entry_date;
    v_rate_type:='identity';v_observed_at:=now();
  else
    select r.rate,r.source,r.effective_date,r.rate_type,r.observed_at
      into v_rate,v_source,v_rate_date,v_rate_type,v_observed_at
    from public.workspace_fx_rates r
    where r.workspace_id=new.workspace_id and r.from_currency=new.currency_code
      and r.to_currency=v_functional_currency and r.effective_date<=new.entry_date
    order by r.effective_date desc limit 1;
    if not found then raise exception using errcode='23514',message='fx_rate_missing_for_journal_posting'; end if;
  end if;
  update public.journal_entry_lines set debit_functional=debit*v_rate,credit_functional=credit*v_rate
  where workspace_id=new.workspace_id and entry_id=new.id;
  select coalesce(sum(debit_functional),0),coalesce(sum(credit_functional),0)
    into new.debit_functional_total,new.credit_functional_total
  from public.journal_entry_lines where workspace_id=new.workspace_id and entry_id=new.id;
  new.functional_currency_code:=v_functional_currency;
  new.fx_rate_used:=v_rate;
  new.fx_rate_source:=v_source;
  new.fx_rate_effective_date:=v_rate_date;
  new.fx_rate_type:=v_rate_type;
  new.fx_rate_observed_at:=v_observed_at;
  new.fx_snapshot_status:='captured';
  new.posting_rule_version:='main-workspace-fx-v1';
  return new;
end;
$function$;
revoke all on function public.capture_main_workspace_journal_fx_snapshot() from public,anon,authenticated;

create or replace function public.capture_main_workspace_invoice_fx_snapshot()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_functional_currency text;v_rate numeric(20,10);v_source text;
  v_rate_date date;v_rate_type text;v_observed_at timestamptz;
begin
  if new.is_draft is distinct from false then return new; end if;
  if tg_op='UPDATE' and old.is_draft=false then return new; end if;
  select currency_code into v_functional_currency from public.workspace_settings
  where workspace_id=new.workspace_id;
  if v_functional_currency is null or v_functional_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode='23514',message='workspace_functional_currency_missing';
  end if;
  if upper(new.currency)=v_functional_currency then
    v_rate:=1;v_source:='identity';v_rate_date:=new.issue_date;
    v_rate_type:='identity';v_observed_at:=now();
  else
    select r.rate,r.source,r.effective_date,r.rate_type,r.observed_at
      into v_rate,v_source,v_rate_date,v_rate_type,v_observed_at
    from public.workspace_fx_rates r
    where r.workspace_id=new.workspace_id and r.from_currency=upper(new.currency)
      and r.to_currency=v_functional_currency and r.effective_date<=new.issue_date
    order by r.effective_date desc limit 1;
    if not found then raise exception using errcode='23514',message='invoice_fx_rate_missing_for_issuance'; end if;
  end if;
  new.functional_currency_code:=v_functional_currency;
  new.fx_rate_used:=v_rate;
  new.fx_rate_source:=v_source;
  new.fx_rate_effective_date:=v_rate_date;
  new.fx_rate_type:=v_rate_type;
  new.fx_rate_observed_at:=v_observed_at;
  new.fx_snapshot_status:='captured';
  return new;
end;
$function$;
revoke all on function public.capture_main_workspace_invoice_fx_snapshot() from public,anon,authenticated;

commit;
