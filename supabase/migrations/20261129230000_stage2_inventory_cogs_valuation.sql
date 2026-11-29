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

commit;
