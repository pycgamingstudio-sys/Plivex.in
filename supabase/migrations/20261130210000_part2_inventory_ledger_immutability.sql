-- Part 2: make inventory movement history auditable and append-only.
-- Additive only. Existing rows are backfilled from their recorded creation time.
begin;

alter table global.stock_movements
  add column if not exists effective_at timestamptz,
  add column if not exists posted_at timestamptz,
  add column if not exists reason text;

update global.stock_movements
set effective_at = coalesce(effective_at, created_at),
    posted_at = coalesce(posted_at, created_at),
    reason = coalesce(nullif(btrim(reason), ''), nullif(btrim(notes), ''), 'legacy_record')
where effective_at is null or posted_at is null or reason is null or btrim(reason) = '';

alter table global.stock_movements
  alter column effective_at set default now(),
  alter column effective_at set not null,
  alter column posted_at set default now(),
  alter column posted_at set not null,
  alter column reason set default 'system_generated',
  alter column reason set not null;

alter table global.warehouse_stock_movements
  add column if not exists effective_at timestamptz,
  add column if not exists posted_at timestamptz,
  add column if not exists source_warehouse_id uuid,
  add column if not exists destination_warehouse_id uuid,
  add column if not exists reason text;

update global.warehouse_stock_movements m
set effective_at = coalesce(m.effective_at, m.created_at),
    posted_at = coalesce(m.posted_at, m.created_at),
    reason = coalesce(nullif(btrim(m.reason), ''), nullif(btrim(m.notes), ''), m.movement_type),
    source_warehouse_id = coalesce(
      m.source_warehouse_id,
      case when m.movement_type = 'transfer_out' then m.warehouse_id
           when m.movement_type = 'transfer_in' then t.from_warehouse_id end
    ),
    destination_warehouse_id = coalesce(
      m.destination_warehouse_id,
      case when m.movement_type = 'transfer_in' then m.warehouse_id
           when m.movement_type = 'transfer_out' then t.to_warehouse_id
           when m.movement_type = 'receipt' then m.warehouse_id end
    )
from global.stock_transfers t
where m.reference_type = 'stock_transfer' and m.reference_id = t.id
  and t.workspace_id = m.workspace_id;

update global.warehouse_stock_movements
set effective_at = coalesce(effective_at, created_at),
    posted_at = coalesce(posted_at, created_at),
    reason = coalesce(nullif(btrim(reason), ''), nullif(btrim(notes), ''), movement_type),
    destination_warehouse_id = coalesce(destination_warehouse_id,
      case when movement_type = 'receipt' then warehouse_id end)
where effective_at is null or posted_at is null or reason is null
   or btrim(reason) = '' or (movement_type = 'receipt' and destination_warehouse_id is null);

alter table global.warehouse_stock_movements
  alter column effective_at set default now(),
  alter column effective_at set not null,
  alter column posted_at set default now(),
  alter column posted_at set not null,
  alter column reason set default 'system_generated',
  alter column reason set not null;

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname='global_warehouse_stock_movements_source_fk') then
    alter table global.warehouse_stock_movements
      add constraint global_warehouse_stock_movements_source_fk
      foreign key (workspace_id, source_warehouse_id)
      references global.warehouses(workspace_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname='global_warehouse_stock_movements_destination_fk') then
    alter table global.warehouse_stock_movements
      add constraint global_warehouse_stock_movements_destination_fk
      foreign key (workspace_id, destination_warehouse_id)
      references global.warehouses(workspace_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname='global_warehouse_stock_movements_transfer_locations_check') then
    alter table global.warehouse_stock_movements
      add constraint global_warehouse_stock_movements_transfer_locations_check
      check (
        movement_type not in ('transfer_in','transfer_out')
        or (source_warehouse_id is not null and destination_warehouse_id is not null
            and source_warehouse_id <> destination_warehouse_id)
      ) not valid;
  end if;
end
$constraints$;

alter table global.warehouse_stock_movements
  validate constraint global_warehouse_stock_movements_transfer_locations_check;

create index if not exists global_stock_movements_effective_idx
  on global.stock_movements(workspace_id, product_id, effective_at desc, posted_at desc);
create index if not exists global_warehouse_stock_movements_effective_idx
  on global.warehouse_stock_movements(workspace_id, product_id, effective_at desc, posted_at desc);

create or replace function global.reject_inventory_movement_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, global
as $function$
begin
  -- Explicit workspace deletion/reset is the only supported ledger purge.
  if tg_op = 'DELETE'
     and not exists (select 1 from global.workspaces w where w.id = old.workspace_id) then
    return old;
  end if;
  raise exception using errcode = '55000',
    message = 'Inventory movement history is append-only; post a compensating movement instead';
end;
$function$;

revoke all on function global.reject_inventory_movement_mutation() from public, anon, authenticated;

drop trigger if exists global_stock_movements_append_only on global.stock_movements;
create trigger global_stock_movements_append_only
before update or delete on global.stock_movements
for each row execute function global.reject_inventory_movement_mutation();

drop trigger if exists global_warehouse_stock_movements_append_only on global.warehouse_stock_movements;
create trigger global_warehouse_stock_movements_append_only
before update or delete on global.warehouse_stock_movements
for each row execute function global.reject_inventory_movement_mutation();

comment on column global.stock_movements.effective_at is
  'Business-effective time of this immutable stock movement; distinct from posted_at.';
comment on column global.stock_movements.posted_at is
  'System posting time of this immutable stock movement.';
comment on column global.warehouse_stock_movements.effective_at is
  'Business-effective time of this immutable warehouse stock movement; distinct from posted_at.';
comment on column global.warehouse_stock_movements.posted_at is
  'System posting time of this immutable warehouse stock movement.';
comment on column global.warehouse_stock_movements.reason is
  'Required audit reason; corrections must be new compensating movements.';
comment on column global.warehouse_stock_movements.source_warehouse_id is
  'Source warehouse for a transfer movement, when applicable.';
comment on column global.warehouse_stock_movements.destination_warehouse_id is
  'Destination warehouse for a transfer or receipt movement, when applicable.';

commit;
