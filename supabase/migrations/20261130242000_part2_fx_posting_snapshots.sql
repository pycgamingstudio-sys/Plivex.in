-- Part 2: immutable FX rates and functional-currency snapshots for posted journals.
begin;

alter table public.journal_entries
  add column if not exists functional_currency_code text,
  add column if not exists fx_rate_used numeric(20,10),
  add column if not exists fx_rate_source text,
  add column if not exists fx_rate_effective_date date,
  add column if not exists fx_snapshot_status text not null default 'pending',
  add column if not exists posting_rule_version text,
  add column if not exists debit_functional_total numeric,
  add column if not exists credit_functional_total numeric;

alter table public.journal_entry_lines
  add column if not exists debit_functional numeric,
  add column if not exists credit_functional numeric;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='journal_entries_fx_snapshot_status_check') then
    alter table public.journal_entries add constraint journal_entries_fx_snapshot_status_check
      check(fx_snapshot_status in ('pending','captured','legacy_unconverted'));
  end if;
  if not exists(select 1 from pg_constraint where conname='journal_entries_functional_currency_check') then
    alter table public.journal_entries add constraint journal_entries_functional_currency_check
      check(functional_currency_code is null or functional_currency_code ~ '^[A-Z]{3}$');
  end if;
  if not exists(select 1 from pg_constraint where conname='journal_entries_fx_rate_check') then
    alter table public.journal_entries add constraint journal_entries_fx_rate_check
      check(fx_rate_used is null or fx_rate_used>0);
  end if;
end
$constraints$;

-- Historical posted journals remain identifiable as legacy until their original
-- functional-currency rate can be proven; do not invent historical FX rates.
update public.journal_entries
set fx_snapshot_status='legacy_unconverted'
where status='posted' and fx_snapshot_status='pending';

create index if not exists workspace_fx_rates_lookup_idx
  on public.workspace_fx_rates(workspace_id,from_currency,to_currency,effective_date desc);

create or replace function public.reject_workspace_fx_rate_mutation()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
begin
  if tg_op='DELETE' and not exists(
    select 1 from public.workspace_settings s where s.workspace_id=old.workspace_id
  ) then return old; end if;
  raise exception using errcode='55000',
    message='fx_rate_history_is_immutable_create_a_new_effective_date';
end;
$function$;
revoke all on function public.reject_workspace_fx_rate_mutation() from public,anon,authenticated;
drop trigger if exists workspace_fx_rates_append_only on public.workspace_fx_rates;
create trigger workspace_fx_rates_append_only
before update or delete on public.workspace_fx_rates
for each row execute function public.reject_workspace_fx_rate_mutation();

create or replace function public.main_workspace_save_fx_rate(
  p_workspace_id text,p_from_currency text,p_to_currency text,p_rate numeric,
  p_effective_date date,p_source text default 'manual'
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;v_existing public.workspace_fx_rates%rowtype;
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
  insert into public.workspace_fx_rates(
    workspace_id,from_currency,to_currency,rate,effective_date,source,created_by
  ) values (
    p_workspace_id,p_from_currency,p_to_currency,p_rate,p_effective_date,
    left(coalesce(nullif(btrim(p_source),''),'manual'),80),v_user
  )
  on conflict(workspace_id,from_currency,to_currency,effective_date) do nothing
  returning id into v_id;

  if v_id is null then
    select * into v_existing from public.workspace_fx_rates
    where workspace_id=p_workspace_id and from_currency=p_from_currency
      and to_currency=p_to_currency and effective_date=p_effective_date;
    if v_existing.rate<>p_rate or v_existing.source<>left(coalesce(nullif(btrim(p_source),''),'manual'),80) then
      return jsonb_build_object('ok',false,'reason','fx_rate_immutable_use_new_effective_date');
    end if;
    return jsonb_build_object('ok',true,'rate_id',v_existing.id,'duplicate',true);
  end if;

  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'fx.rate_saved','fx_rate',v_id::text,
    jsonb_build_object('from',p_from_currency,'to',p_to_currency,'rate',p_rate,
      'date',p_effective_date,'source',left(coalesce(nullif(btrim(p_source),''),'manual'),80))
  );
  return jsonb_build_object('ok',true,'rate_id',v_id,'duplicate',false);
end;
$function$;

create or replace function public.capture_main_workspace_journal_fx_snapshot()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_functional_currency text;
  v_rate numeric(20,10);
  v_source text;
  v_rate_date date;
begin
  if new.status<>'posted' then return new; end if;
  if tg_op='UPDATE' and old.status='posted' then return new; end if;

  select currency_code into v_functional_currency
  from public.workspace_settings where workspace_id=new.workspace_id;
  if v_functional_currency is null or v_functional_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode='23514',message='workspace_functional_currency_missing';
  end if;

  if new.currency_code=v_functional_currency then
    v_rate:=1;
    v_source:='identity';
    v_rate_date:=new.entry_date;
  else
    select r.rate,r.source,r.effective_date
      into v_rate,v_source,v_rate_date
    from public.workspace_fx_rates r
    where r.workspace_id=new.workspace_id
      and r.from_currency=new.currency_code
      and r.to_currency=v_functional_currency
      and r.effective_date<=new.entry_date
    order by r.effective_date desc
    limit 1;
    if not found then
      raise exception using errcode='23514',message='fx_rate_missing_for_journal_posting';
    end if;
  end if;

  -- The header is still draft during this BEFORE trigger, so the existing
  -- posted-line immutability guard allows this one-time functional snapshot.
  update public.journal_entry_lines
  set debit_functional=debit*v_rate,
      credit_functional=credit*v_rate
  where workspace_id=new.workspace_id and entry_id=new.id;

  select coalesce(sum(debit_functional),0),coalesce(sum(credit_functional),0)
    into new.debit_functional_total,new.credit_functional_total
  from public.journal_entry_lines
  where workspace_id=new.workspace_id and entry_id=new.id;

  new.functional_currency_code:=v_functional_currency;
  new.fx_rate_used:=v_rate;
  new.fx_rate_source:=v_source;
  new.fx_rate_effective_date:=v_rate_date;
  new.fx_snapshot_status:='captured';
  new.posting_rule_version:='main-workspace-fx-v1';
  return new;
end;
$function$;
revoke all on function public.capture_main_workspace_journal_fx_snapshot() from public,anon,authenticated;
drop trigger if exists main_workspace_journal_fx_snapshot on public.journal_entries;
create trigger main_workspace_journal_fx_snapshot
before update of status on public.journal_entries
for each row execute function public.capture_main_workspace_journal_fx_snapshot();

create or replace function public.assert_main_workspace_posted_journal_balanced()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_workspace_id text;
  v_entry_id uuid;
  v_status text;
  v_fx_status text;
  v_line_count integer;
  v_debits numeric;
  v_credits numeric;
  v_functional_debits numeric;
  v_functional_credits numeric;
  v_header_functional_debits numeric;
  v_header_functional_credits numeric;
begin
  if tg_table_name='journal_entries' then
    if tg_op='DELETE' then v_workspace_id:=old.workspace_id;v_entry_id:=old.id;
    else v_workspace_id:=new.workspace_id;v_entry_id:=new.id; end if;
  else
    if tg_op='DELETE' then v_workspace_id:=old.workspace_id;v_entry_id:=old.entry_id;
    else v_workspace_id:=new.workspace_id;v_entry_id:=new.entry_id; end if;
  end if;

  select status,fx_snapshot_status,debit_functional_total,credit_functional_total
    into v_status,v_fx_status,v_header_functional_debits,v_header_functional_credits
  from public.journal_entries
  where workspace_id=v_workspace_id and id=v_entry_id;
  if v_status is distinct from 'posted' then return null; end if;

  select count(*)::integer,coalesce(sum(debit),0),coalesce(sum(credit),0),
         coalesce(sum(debit_functional),0),coalesce(sum(credit_functional),0)
    into v_line_count,v_debits,v_credits,v_functional_debits,v_functional_credits
  from public.journal_entry_lines
  where workspace_id=v_workspace_id and entry_id=v_entry_id;

  if v_line_count<2 or v_debits<=0 or v_debits<>v_credits then
    raise exception using errcode='23514',message='posted_journal_must_balance';
  end if;
  if v_fx_status='captured' and (
    v_header_functional_debits is null or v_header_functional_credits is null
    or v_functional_debits<>v_functional_credits
    or v_header_functional_debits<>v_header_functional_credits
    or v_functional_debits<>v_header_functional_debits
  ) then
    raise exception using errcode='23514',message='posted_journal_functional_currency_must_balance';
  end if;
  return null;
end;
$function$;
revoke all on function public.assert_main_workspace_posted_journal_balanced() from public,anon,authenticated;

create or replace function public.main_workspace_post_journal_entry(
  p_workspace_id text,p_entry_id uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_entry public.journal_entries%rowtype;
  v_functional_currency text;
  v_rate_exists boolean:=false;
  v_debits numeric;
  v_credits numeric;
  v_count integer;
  v_updated uuid;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;

  select * into v_entry from public.journal_entries
  where workspace_id=p_workspace_id and id=p_entry_id and status='draft'
  for update;
  if not found then return jsonb_build_object('ok',false,'reason','journal_draft_not_found'); end if;

  select coalesce(sum(debit),0),coalesce(sum(credit),0),count(*)
    into v_debits,v_credits,v_count
  from public.journal_entry_lines where workspace_id=p_workspace_id and entry_id=p_entry_id;
  if v_count<2 or v_debits<=0 or v_debits<>v_credits then
    return jsonb_build_object('ok',false,'reason','journal_not_balanced');
  end if;

  select currency_code into v_functional_currency
  from public.workspace_settings where workspace_id=p_workspace_id;
  if v_functional_currency is null then
    return jsonb_build_object('ok',false,'reason','workspace_functional_currency_missing');
  end if;
  if v_entry.currency_code<>v_functional_currency then
    select exists(
      select 1 from public.workspace_fx_rates r
      where r.workspace_id=p_workspace_id and r.from_currency=v_entry.currency_code
        and r.to_currency=v_functional_currency and r.effective_date<=v_entry.entry_date
    ) into v_rate_exists;
    if not v_rate_exists then
      return jsonb_build_object('ok',false,'reason','fx_rate_missing_for_journal_posting',
        'transaction_currency',v_entry.currency_code,'functional_currency',v_functional_currency,
        'entry_date',v_entry.entry_date);
    end if;
  end if;

  update public.journal_entries set status='posted',posted_by=v_user,posted_at=now()
  where workspace_id=p_workspace_id and id=p_entry_id returning id into v_updated;

  select * into v_entry from public.journal_entries
  where workspace_id=p_workspace_id and id=v_updated;

  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'accounting.journal_posted','journal_entry',v_updated::text,
    jsonb_build_object(
      'debits',v_debits,'credits',v_credits,
      'functional_currency_code',v_entry.functional_currency_code,
      'fx_rate_used',v_entry.fx_rate_used,'fx_rate_source',v_entry.fx_rate_source,
      'fx_rate_effective_date',v_entry.fx_rate_effective_date,
      'posting_rule_version',v_entry.posting_rule_version
    )
  );
  return jsonb_build_object(
    'ok',true,'entry_id',v_updated,
    'functional_currency_code',v_entry.functional_currency_code,
    'fx_rate_used',v_entry.fx_rate_used,'fx_rate_source',v_entry.fx_rate_source
  );
end;
$function$;

revoke all on function public.main_workspace_post_journal_entry(text,uuid) from public,anon;
grant execute on function public.main_workspace_post_journal_entry(text,uuid) to authenticated;

commit;
