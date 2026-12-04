-- Part 2: preserve invoice transaction-to-functional currency FX at issuance.
begin;

alter table public.invoices
  add column if not exists functional_currency_code text,
  add column if not exists fx_rate_used numeric(20,10),
  add column if not exists fx_rate_source text,
  add column if not exists fx_rate_effective_date date,
  add column if not exists fx_snapshot_status text not null default 'pending';

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='invoices_fx_snapshot_status_check') then
    alter table public.invoices add constraint invoices_fx_snapshot_status_check
      check(fx_snapshot_status in ('pending','captured','legacy_unconverted'));
  end if;
  if not exists(select 1 from pg_constraint where conname='invoices_functional_currency_check') then
    alter table public.invoices add constraint invoices_functional_currency_check
      check(functional_currency_code is null or functional_currency_code ~ '^[A-Z]{3}$');
  end if;
  if not exists(select 1 from pg_constraint where conname='invoices_fx_rate_check') then
    alter table public.invoices add constraint invoices_fx_rate_check
      check(fx_rate_used is null or fx_rate_used>0);
  end if;
end
$constraints$;

-- Historical invoices are not assigned a guessed exchange rate.
update public.invoices
set fx_snapshot_status='legacy_unconverted'
where is_draft=false and fx_snapshot_status='pending';

create or replace function public.capture_main_workspace_invoice_fx_snapshot()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_functional_currency text;
  v_rate numeric(20,10);
  v_source text;
  v_rate_date date;
begin
  if new.is_draft is distinct from false then return new; end if;
  if tg_op='UPDATE' and old.is_draft=false then return new; end if;

  select currency_code into v_functional_currency
  from public.workspace_settings where workspace_id=new.workspace_id;
  if v_functional_currency is null or v_functional_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode='23514',message='workspace_functional_currency_missing';
  end if;

  if upper(new.currency)=v_functional_currency then
    v_rate:=1;v_source:='identity';v_rate_date:=new.issue_date;
  else
    select r.rate,r.source,r.effective_date into v_rate,v_source,v_rate_date
    from public.workspace_fx_rates r
    where r.workspace_id=new.workspace_id and r.from_currency=upper(new.currency)
      and r.to_currency=v_functional_currency and r.effective_date<=new.issue_date
    order by r.effective_date desc limit 1;
    if not found then
      raise exception using errcode='23514',message='invoice_fx_rate_missing_for_issuance';
    end if;
  end if;

  new.functional_currency_code:=v_functional_currency;
  new.fx_rate_used:=v_rate;
  new.fx_rate_source:=v_source;
  new.fx_rate_effective_date:=v_rate_date;
  new.fx_snapshot_status:='captured';
  return new;
end;
$function$;
revoke all on function public.capture_main_workspace_invoice_fx_snapshot() from public,anon,authenticated;
drop trigger if exists main_workspace_invoice_fx_snapshot on public.invoices;
create trigger main_workspace_invoice_fx_snapshot
before insert or update of is_draft on public.invoices
for each row execute function public.capture_main_workspace_invoice_fx_snapshot();

comment on column public.invoices.functional_currency_code is
  'Workspace/entity functional currency fixed at invoice issuance.';
comment on column public.invoices.fx_rate_used is
  'Exact transaction-to-functional FX rate snapshotted at invoice issuance.';
comment on column public.invoices.fx_rate_source is
  'FX source or identity marker used at invoice issuance.';
comment on column public.invoices.fx_rate_effective_date is
  'Effective date of the FX rate used at invoice issuance.';

commit;
