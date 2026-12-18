begin;

create table public.workspace_invoice_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  name text not null check (length(btrim(name)) between 1 and 120),
  tax_rate numeric(8,4) not null default 0 check (tax_rate between 0 and 100),
  display_currency text not null check (display_currency ~ '^[A-Z]{3}$'),
  notes text not null default '' check (length(notes) <= 2000),
  terms text not null default '' check (length(terms) <= 4000),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id,id)
);

create index workspace_invoice_templates_workspace_created
  on public.workspace_invoice_templates(workspace_id,created_at desc);

create or replace function public.main_workspace_invoice_template_guard()
returns trigger
language plpgsql
set search_path=pg_catalog,public
as $function$
begin
  if new.workspace_id is distinct from old.workspace_id
     or new.created_by is distinct from old.created_by then
    raise exception 'invoice_template_identity_immutable' using errcode='42501';
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create trigger workspace_invoice_templates_identity_guard
  before update on public.workspace_invoice_templates
  for each row execute function public.main_workspace_invoice_template_guard();

alter table public.workspace_invoice_templates enable row level security;
revoke all on public.workspace_invoice_templates from public,anon,authenticated;
grant select,insert,update,delete on public.workspace_invoice_templates to authenticated;

create policy workspace_invoice_templates_read
  on public.workspace_invoice_templates for select to authenticated
  using (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.read')
  );

create policy workspace_invoice_templates_insert
  on public.workspace_invoice_templates for insert to authenticated
  with check (
    created_by=auth.uid()
    and public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  );

create policy workspace_invoice_templates_update
  on public.workspace_invoice_templates for update to authenticated
  using (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  )
  with check (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  );

create policy workspace_invoice_templates_delete
  on public.workspace_invoice_templates for delete to authenticated
  using (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  );

commit;
