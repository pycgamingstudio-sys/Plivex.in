-- A client can receive multiple invoices. Keep number and issuance request uniqueness.
set local lock_timeout = '3s';
create index if not exists invoices_ws_client_lookup_idx
  on public.invoices (workspace_id, client_id) where client_id is not null;
drop index if exists public.invoices_ws_client_id_uq;
