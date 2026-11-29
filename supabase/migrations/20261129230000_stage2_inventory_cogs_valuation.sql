-- Snapshot the purchase cost used by each invoice stock allocation.
-- Batch quantities are decremented during issuance, but their unit costs remain immutable;
-- this trigger copies that cost onto the allocation so later receipts/returns cannot rewrite COGS history.
begin;

alter table global.invoice_stock_allocations
  add column if not exists currency_code text,
  add column if not exists unit_cost_minor bigint,
  add column if not exists extended_cost_minor bigint,
  add column if not exists valuation_status text;

update global.invoice_stock_allocations a
set currency_code = coalesce(i.currency_code, w.currency_code),
    unit_cost_minor = (
      select b.unit_cost_minor from global.inventory_batches b
      where b.id = a.batch_id and b.workspace_id = a.workspace_id
        and b.product_id = a.product_id and b.warehouse_id = a.warehouse_id
    ),
    extended_cost_minor = (
      select round(a.quantity * b.unit_cost_minor)::bigint
      from global.inventory_batches b
      where b.id = a.batch_id and b.workspace_id = a.workspace_id
        and b.product_id = a.product_id and b.warehouse_id = a.warehouse_id
        and b.unit_cost_minor is not null
    ),
    valuation_status = case when exists (
      select 1 from global.inventory_batches b
      where b.id = a.batch_id and b.workspace_id = a.workspace_id
        and b.product_id = a.product_id and b.warehouse_id = a.warehouse_id
        and b.unit_cost_minor is not null
    ) then 'valued' else 'untracked' end
from global.invoices i
join global.workspaces w on w.id = i.workspace_id
where i.workspace_id = a.workspace_id and i.id = a.invoice_id;

alter table global.invoice_stock_allocations
  alter column currency_code set not null,
  alter column valuation_status set default 'untracked',
  alter column valuation_status set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'invoice_stock_allocations_currency_format'
      and conrelid = 'global.invoice_stock_allocations'::regclass
  ) then
    alter table global.invoice_stock_allocations
      add constraint invoice_stock_allocations_currency_format
      check (currency_code ~ '^[A-Z]{3}$');
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'invoice_stock_allocations_cost_nonnegative'
      and conrelid = 'global.invoice_stock_allocations'::regclass
  ) then
    alter table global.invoice_stock_allocations
      add constraint invoice_stock_allocations_cost_nonnegative
      check (
        (unit_cost_minor is null or unit_cost_minor >= 0)
        and (extended_cost_minor is null or extended_cost_minor >= 0)
      );
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'invoice_stock_allocations_valuation_status'
      and conrelid = 'global.invoice_stock_allocations'::regclass
  ) then
    alter table global.invoice_stock_allocations
      add constraint invoice_stock_allocations_valuation_status
      check (valuation_status in ('valued','untracked'));
  end if;
end
$$;

create or replace function global.capture_invoice_stock_allocation_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, global
as $function$
declare
  v_currency text;
  v_unit_cost bigint;
begin
  select coalesce(i.currency_code, w.currency_code)
    into v_currency
  from global.invoices i
  join global.workspaces w on w.id = i.workspace_id
  where i.workspace_id = new.workspace_id
    and i.id = new.invoice_id;

  if v_currency is null or v_currency !~ '^[A-Z]{3}$' then
    raise exception 'invoice_currency_missing';
  end if;
  new.currency_code := v_currency;

  if new.batch_id is null then
    new.unit_cost_minor := null;
    new.extended_cost_minor := null;
    new.valuation_status := 'untracked';
    return new;
  end if;

  select b.unit_cost_minor
    into v_unit_cost
  from global.inventory_batches b
  where b.id = new.batch_id
    and b.workspace_id = new.workspace_id
    and b.product_id = new.product_id
    and b.warehouse_id = new.warehouse_id
  for key share;

  if not found then
    raise exception 'allocation_batch_mismatch';
  end if;

  if v_unit_cost is null then
    new.unit_cost_minor := null;
    new.extended_cost_minor := null;
    new.valuation_status := 'untracked';
  else
    new.unit_cost_minor := v_unit_cost;
    new.extended_cost_minor := round(new.quantity * v_unit_cost)::bigint;
    new.valuation_status := 'valued';
  end if;
  return new;
end;
$function$;

drop trigger if exists invoice_stock_allocation_cost_snapshot
  on global.invoice_stock_allocations;
create trigger invoice_stock_allocation_cost_snapshot
before insert on global.invoice_stock_allocations
for each row execute function global.capture_invoice_stock_allocation_cost();

revoke all on function global.capture_invoice_stock_allocation_cost()
  from public, anon, authenticated;

create or replace view global.invoice_stock_valuation
with (security_invoker = true)
as
select
  workspace_id,
  invoice_id,
  currency_code,
  sum(quantity) as allocated_quantity,
  coalesce(sum(extended_cost_minor) filter (where valuation_status = 'valued'), 0)::bigint
    as valued_cost_minor,
  coalesce(sum(quantity) filter (where valuation_status = 'untracked'), 0)::numeric(18,4)
    as untracked_quantity,
  count(*)::integer as allocation_count
from global.invoice_stock_allocations
group by workspace_id, invoice_id, currency_code;

grant select on global.invoice_stock_valuation to authenticated;


-- Post immutable, idempotent COGS journals only after every stock allocation is valued.
alter table global.journal_entries
  drop constraint if exists global_journal_entries_source_type_check;
alter table global.journal_entries
  add constraint global_journal_entries_source_type_check
  check (source_type in (
    'manual','opening_balance','invoice_issued','invoice_payment','invoice_refund',
    'expense','purchase','purchase_payment','fx_revaluation','stock_adjustment','inventory_cogs'
  ));

create or replace function global.post_invoice_inventory_cogs()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, global
as $function$
declare
  v_invoice global.invoices%rowtype;
  v_workspace global.workspaces%rowtype;
  v_inventory_account uuid;
  v_cogs_account uuid;
  v_total_cost bigint;
  v_untracked numeric(18,4);
  v_currency text;
  v_actor uuid;
  v_key uuid;
  v_fingerprint text;
  v_entry global.journal_entries%rowtype;
begin
  select * into v_invoice
  from global.invoices
  where workspace_id = new.workspace_id and id = new.invoice_id;
  if not found or v_invoice.status <> 'issued' then return new; end if;

  select
    coalesce(sum(extended_cost_minor) filter (where valuation_status = 'valued'), 0)::bigint,
    coalesce(sum(quantity) filter (where valuation_status = 'untracked'), 0)::numeric(18,4)
  into v_total_cost, v_untracked
  from global.invoice_stock_allocations
  where workspace_id = new.workspace_id and invoice_id = new.invoice_id;

  -- Never silently understate COGS; untracked stock remains visible in the valuation view.
  if coalesce(v_untracked, 0) > 0 or v_total_cost <= 0 then return new; end if;

  select * into v_workspace from global.workspaces where id = new.workspace_id;
  v_currency := upper(coalesce(v_invoice.currency_code, v_workspace.currency_code));
  if v_currency is null or v_currency !~ '^[A-Z]{3} then
    raise exception using errcode='22023', message='inventory_cogs_currency_mismatch';
  end if;

  select id into v_inventory_account from global.accounting_accounts
  where workspace_id = new.workspace_id and code = '1200'
    and account_type = 'asset' and normal_balance = 'debit' and is_active = true;
  select id into v_cogs_account from global.accounting_accounts
  where workspace_id = new.workspace_id and code = '5000'
    and account_type = 'expense' and normal_balance = 'debit' and is_active = true;
  if v_inventory_account is null or v_cogs_account is null then
    raise exception using errcode='P0001', message='inventory_cogs_chart_account_missing';
  end if;

  v_actor := v_invoice.created_by;
  if v_actor is null then raise exception using errcode='23502', message='inventory_cogs_actor_required'; end if;
  v_key := md5('plivex:inventory-cogs:' || new.workspace_id::text || ':' || new.invoice_id::text)::uuid;
  v_fingerprint := md5(jsonb_build_object(
    'invoice_id', new.invoice_id, 'currency_code', v_currency,
    'cost_minor', v_total_cost, 'source', 'invoice_stock_allocations'
  )::text);

  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text || ':' || v_key::text, 0));
  select * into v_entry from global.journal_entries
  where workspace_id = new.workspace_id and idempotency_key = v_key for update;
  if found then
    if v_entry.request_fingerprint is distinct from v_fingerprint
      or v_entry.source_type <> 'inventory_cogs'
      or v_entry.source_id is distinct from new.invoice_id then
      raise exception using errcode='23505', message='inventory_cogs_idempotency_conflict';
    end if;
    return new;
  end if;

  insert into global.journal_entries(
    workspace_id, entry_date, currency_code, memo, source_type, source_id,
    idempotency_key, request_fingerprint, posted_by
  ) values (
    new.workspace_id, v_invoice.issue_date, v_currency,
    left('Cost of goods sold for invoice ' || coalesce(v_invoice.invoice_number, new.invoice_id::text), 500),
    'inventory_cogs', new.invoice_id, v_key, v_fingerprint, v_actor
  ) returning * into v_entry;

  insert into global.journal_entry_lines(
    workspace_id, journal_entry_id, account_id, description, debit_minor, credit_minor
  ) values
    (new.workspace_id, v_entry.id, v_cogs_account, 'Cost of goods sold', v_total_cost, 0),
    (new.workspace_id, v_entry.id, v_inventory_account, 'Inventory relieved on sale', 0, v_total_cost);
  return new;
end;
$function$;

drop trigger if exists invoice_inventory_cogs_journal on global.invoice_stock_allocations;
create constraint trigger invoice_inventory_cogs_journal
after insert or update on global.invoice_stock_allocations
deferrable initially deferred
for each row execute function global.post_invoice_inventory_cogs();

revoke all on function global.post_invoice_inventory_cogs() from public, anon, authenticated;

commit;
 or v_currency <> v_workspace.currency_code then
    raise exception using errcode='22023', message='inventory_cogs_currency_mismatch';
  end if;

  select id into v_inventory_account from global.accounting_accounts
  where workspace_id = new.workspace_id and code = '1200'
    and account_type = 'asset' and normal_balance = 'debit' and is_active = true;
  select id into v_cogs_account from global.accounting_accounts
  where workspace_id = new.workspace_id and code = '5000'
    and account_type = 'expense' and normal_balance = 'debit' and is_active = true;
  if v_inventory_account is null or v_cogs_account is null then
    raise exception using errcode='P0001', message='inventory_cogs_chart_account_missing';
  end if;

  v_actor := v_invoice.created_by;
  if v_actor is null then raise exception using errcode='23502', message='inventory_cogs_actor_required'; end if;
  v_key := md5('plivex:inventory-cogs:' || new.workspace_id::text || ':' || new.invoice_id::text)::uuid;
  v_fingerprint := md5(jsonb_build_object(
    'invoice_id', new.invoice_id, 'currency_code', v_currency,
    'cost_minor', v_total_cost, 'source', 'invoice_stock_allocations'
  )::text);

  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text || ':' || v_key::text, 0));
  select * into v_entry from global.journal_entries
  where workspace_id = new.workspace_id and idempotency_key = v_key for update;
  if found then
    if v_entry.request_fingerprint is distinct from v_fingerprint
      or v_entry.source_type <> 'inventory_cogs'
      or v_entry.source_id is distinct from new.invoice_id then
      raise exception using errcode='23505', message='inventory_cogs_idempotency_conflict';
    end if;
    return new;
  end if;

  insert into global.journal_entries(
    workspace_id, entry_date, currency_code, memo, source_type, source_id,
    idempotency_key, request_fingerprint, posted_by
  ) values (
    new.workspace_id, v_invoice.issue_date, v_currency,
    left('Cost of goods sold for invoice ' || coalesce(v_invoice.invoice_number, new.invoice_id::text), 500),
    'inventory_cogs', new.invoice_id, v_key, v_fingerprint, v_actor
  ) returning * into v_entry;

  insert into global.journal_entry_lines(
    workspace_id, journal_entry_id, account_id, description, debit_minor, credit_minor
  ) values
    (new.workspace_id, v_entry.id, v_cogs_account, 'Cost of goods sold', v_total_cost, 0),
    (new.workspace_id, v_entry.id, v_inventory_account, 'Inventory relieved on sale', 0, v_total_cost);
  return new;
end;
$function$;

drop trigger if exists invoice_inventory_cogs_journal on global.invoice_stock_allocations;
create constraint trigger invoice_inventory_cogs_journal
after insert or update on global.invoice_stock_allocations
deferrable initially deferred
for each row execute function global.post_invoice_inventory_cogs();

revoke all on function global.post_invoice_inventory_cogs() from public, anon, authenticated;

commit;
