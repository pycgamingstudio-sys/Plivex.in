-- Priority 3: workspace-scoped integration registry.
-- Credentials are deliberately excluded; store provider secrets only in server-side
-- Supabase Edge Function secrets or a dedicated encrypted secret store.
begin;

create table if not exists global.integration_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references global.workspaces(id) on delete cascade,
  provider_key text not null check (provider_key in (
    'brevo','resend','whatsapp_cloud','shopify','paddle','cashfree',
    'phonepe','razorpay','stripe','google_drive','microsoft_365',
    'zoho_books','tally','quickbooks','xero','slack','custom_webhook','public_api'
  )),
  status text not null default 'not_connected'
    check (status in ('not_connected','pending','connected','error','disabled')),
  external_account_ref text,
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config)='object')
    check (config::text !~* '"(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|private[_-]?key)"[[:space:]]*:'),
  last_tested_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{1,64}$'),
  connected_by uuid references auth.users(id) on delete set null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider_key)
);

create index if not exists integration_connections_workspace_status_idx
  on global.integration_connections(workspace_id,status);

alter table global.integration_connections enable row level security;

drop policy if exists integration_connections_member_read on global.integration_connections;
create policy integration_connections_member_read
  on global.integration_connections for select to authenticated
  using (global.is_workspace_member(workspace_id));

drop policy if exists integration_connections_owner_insert on global.integration_connections;
create policy integration_connections_owner_insert
  on global.integration_connections for insert to authenticated
  with check (
    created_by=auth.uid()
    and exists (
      select 1 from global.workspace_members m
      where m.workspace_id=integration_connections.workspace_id
        and m.user_id=auth.uid() and m.status='active' and m.role='owner'
    )
  );

drop policy if exists integration_connections_owner_update on global.integration_connections;
create policy integration_connections_owner_update
  on global.integration_connections for update to authenticated
  using (exists (
    select 1 from global.workspace_members m
    where m.workspace_id=integration_connections.workspace_id
      and m.user_id=auth.uid() and m.status='active' and m.role='owner'
  ))
  with check (exists (
    select 1 from global.workspace_members m
    where m.workspace_id=integration_connections.workspace_id
      and m.user_id=auth.uid() and m.status='active' and m.role='owner'
  ));

drop policy if exists integration_connections_owner_delete on global.integration_connections;
create policy integration_connections_owner_delete
  on global.integration_connections for delete to authenticated
  using (exists (
    select 1 from global.workspace_members m
    where m.workspace_id=integration_connections.workspace_id
      and m.user_id=auth.uid() and m.status='active' and m.role='owner'
  ));

revoke all on global.integration_connections from anon, public;
grant select,insert,update,delete on global.integration_connections to authenticated;
grant all on global.integration_connections to service_role;

comment on table global.integration_connections is
  'Workspace-scoped integration connection metadata. Never store API keys, OAuth tokens, passwords, or private keys in config; credentials belong in server-side secret storage.';
comment on column global.integration_connections.config is
  'Non-secret provider settings only. Secret-like JSON keys are rejected by constraint.';
commit;
