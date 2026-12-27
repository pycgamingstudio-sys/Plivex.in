-- Disposable local replay only. No provider connections or credentials.
begin;
alter table public.workspace_integrations
 add column if not exists granted_scopes text[] not null default '{}',
 add column if not exists credential_secret_name text,
 add column if not exists credential_expires_at timestamptz,
 add column if not exists last_success_at timestamptz,
 add column if not exists last_error_at timestamptz,
 add column if not exists health_status text not null default 'unknown';
notify pgrst, 'reload schema';
commit;
