-- Persist confirmed Main Workspace quotations with their server-calculated tax snapshot.
begin;

alter table public.quotations
  add column if not exists client_email text,
  add column if not exists notes text,
  add column if not exists terms text,
  add column if not exists bank text,
  add column if not exists signature text,
  add column if not exists design text not null default 'classic',
  add column if not exists tax_confirmation_key uuid;

create unique index if not exists quotations_workspace_tax_confirmation_key_uq
  on public.quotations(workspace_id,tax_confirmation_key)
  where tax_confirmation_key is not null;

commit;
