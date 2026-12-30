-- The quotation editor always includes notes in a workspace-records write.
set local lock_timeout = '3s';
alter table public.quotations add column if not exists notes text not null default '';
notify pgrst, 'reload schema';
