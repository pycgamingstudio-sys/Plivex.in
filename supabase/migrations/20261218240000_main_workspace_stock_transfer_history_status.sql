begin;

alter table public.stock_transfers
  add column if not exists status text not null default 'completed',
  add column if not exists completed_at timestamptz;

update public.stock_transfers
set status='completed',completed_at=coalesce(completed_at,created_at)
where status is null or status not in ('completed','cancelled') or completed_at is null;

alter table public.stock_transfers alter column completed_at set default now();
alter table public.stock_transfers alter column completed_at set not null;

alter table public.stock_transfers
  drop constraint if exists stock_transfers_status_check;
alter table public.stock_transfers
  add constraint stock_transfers_status_check check(status in ('completed','cancelled'));

create index if not exists stock_transfer_items_workspace_transfer_idx
  on public.stock_transfer_items(workspace_id,transfer_id);

commit;
