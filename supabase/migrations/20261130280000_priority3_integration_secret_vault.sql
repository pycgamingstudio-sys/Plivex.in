-- Priority 3: secure provider credential storage and connection health.
-- Provider credentials are stored only in Supabase Vault; the browser receives status metadata only.
begin;

alter table global.integration_connections
  add column if not exists account_label text,
  add column if not exists credential_secret_name text,
  add column if not exists granted_scopes text[] not null default '{}',
  add column if not exists credential_expires_at timestamptz,
  add column if not exists last_success_at timestamptz,
  add column if not exists last_error_at timestamptz,
  add column if not exists health_status text not null default 'unknown',
  add column if not exists verified_at timestamptz,
  add column if not exists safe_metadata jsonb not null default '{}'::jsonb;

alter table global.integration_connections
  drop constraint if exists integration_connections_health_status_check;
alter table global.integration_connections
  add constraint integration_connections_health_status_check
  check (health_status in ('unknown','healthy','degraded','error'));

alter table global.integration_connections
  drop constraint if exists integration_connections_safe_metadata_check;
alter table global.integration_connections
  add constraint integration_connections_safe_metadata_check
  check (
    jsonb_typeof(safe_metadata) = 'object'
    and safe_metadata::text !~* '"(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|private[_-]?key)"[[:space:]]*:'
  );

create or replace function public.global_list_integration_connections(
  p_user_id uuid,
  p_workspace_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, global, public
as $function$
declare
  v_result jsonb;
begin
  if not exists (
    select 1 from global.workspace_members
    where user_id = p_user_id and workspace_id = p_workspace_id and status = 'active'
  ) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'provider_key', provider_key,
    'status', status,
    'account_label', account_label,
    'has_credentials', (credential_secret_name is not null),
    'granted_scopes', granted_scopes,
    'credential_expires_at', credential_expires_at,
    'last_tested_at', last_tested_at,
    'last_success_at', last_success_at,
    'last_error_at', last_error_at,
    'health_status', health_status,
    'verified_at', verified_at,
    'last_error_code', last_error_code,
    'safe_metadata', safe_metadata,
    'updated_at', updated_at
  ) order by provider_key), '[]'::jsonb)
  into v_result
  from global.integration_connections
  where workspace_id = p_workspace_id;

  return v_result;
end;
$function$;

create or replace function public.global_save_integration_credentials(
  p_user_id uuid,
  p_workspace_id uuid,
  p_provider_key text,
  p_credentials text,
  p_account_label text,
  p_safe_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, global, public, vault
as $function$
declare
  v_old_secret_name text;
  v_secret_name text;
  v_connection_id uuid;
  v_allowed boolean;
begin
  if not exists (
    select 1 from global.workspace_members
    where user_id = p_user_id and workspace_id = p_workspace_id
      and status = 'active' and role = 'owner'
  ) then
    raise exception 'WORKSPACE_OWNER_REQUIRED' using errcode = '42501';
  end if;

  select p_provider_key = any(array[
    'brevo','resend','whatsapp_cloud','shopify','paddle','cashfree',
    'phonepe','razorpay','stripe','google_drive','microsoft_365',
    'zoho_books','tally','quickbooks','xero','slack','custom_webhook','public_api'
  ]::text[]) into v_allowed;
  if not coalesce(v_allowed,false)
    or p_credentials is null or length(p_credentials) < 2 or length(p_credentials) > 12000
    or p_account_label is null or length(btrim(p_account_label)) not between 2 and 160
    or p_safe_metadata is null or jsonb_typeof(p_safe_metadata) <> 'object'
    or p_safe_metadata::text ~* '"(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|private[_-]?key)"[[:space:]]*:' then
    raise exception 'INVALID_INTEGRATION_CREDENTIALS' using errcode = '22023';
  end if;

  perform p_credentials::jsonb;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':' || p_provider_key, 0));

  select credential_secret_name into v_old_secret_name
  from global.integration_connections
  where workspace_id = p_workspace_id and provider_key = p_provider_key
  for update;

  v_secret_name := 'plivex_integration_' || replace(p_workspace_id::text,'-','')
    || '_' || p_provider_key || '_' || replace(gen_random_uuid()::text,'-','');

  perform vault.create_secret(
    p_credentials,
    v_secret_name,
    'Encrypted credentials for a Plivex Main Workspace provider integration'
  );

  insert into global.integration_connections(
    workspace_id, provider_key, status, account_label, credential_secret_name,
    config, safe_metadata, health_status, connected_by, created_by, updated_at
  ) values (
    p_workspace_id, p_provider_key, 'pending', btrim(p_account_label), v_secret_name,
    '{}'::jsonb, p_safe_metadata, 'unknown', p_user_id, p_user_id, now()
  )
  on conflict (workspace_id, provider_key) do update set
    status = 'pending',
    account_label = excluded.account_label,
    credential_secret_name = excluded.credential_secret_name,
    safe_metadata = excluded.safe_metadata,
    health_status = 'unknown',
    last_error_at = null,
    last_error_code = null,
    verified_at = null,
    connected_by = p_user_id,
    updated_at = now()
  returning id into v_connection_id;

  if v_old_secret_name is not null and v_old_secret_name <> v_secret_name then
    delete from vault.secrets where name = v_old_secret_name;
  end if;

  return jsonb_build_object('ok',true,'connection_id',v_connection_id,'status','pending');
end;
$function$;

create or replace function public.global_get_integration_credentials(
  p_workspace_id uuid,
  p_provider_key text
)
returns text
language sql
security definer
set search_path = pg_catalog, global, vault
as $function$
  select d.decrypted_secret
  from global.integration_connections c
  join vault.decrypted_secrets d on d.name = c.credential_secret_name
  where c.workspace_id = p_workspace_id
    and c.provider_key = p_provider_key
    and c.status <> 'disabled'
    and c.credential_secret_name is not null
  limit 1;
$function$;

create or replace function public.global_record_integration_test(
  p_workspace_id uuid,
  p_provider_key text,
  p_ok boolean,
  p_account_label text default null,
  p_error_code text default null,
  p_safe_metadata jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, global, public
as $function$
begin
  if p_ok then
    update global.integration_connections
    set status = 'connected',
        health_status = 'healthy',
        account_label = coalesce(nullif(btrim(p_account_label),''),account_label),
        last_tested_at = now(),
        last_success_at = now(),
        last_error_at = null,
        last_error_code = null,
        verified_at = now(),
        safe_metadata = coalesce(p_safe_metadata,'{}'::jsonb),
        updated_at = now()
    where workspace_id = p_workspace_id and provider_key = p_provider_key;
  else
    update global.integration_connections
    set status = 'error',
        health_status = 'error',
        last_tested_at = now(),
        last_error_at = now(),
        last_error_code = case when p_error_code ~ '^[A-Z0-9_]{1,64}$' then p_error_code else 'PROVIDER_CHECK_FAILED' end,
        verified_at = null,
        updated_at = now()
    where workspace_id = p_workspace_id and provider_key = p_provider_key;
  end if;
  return found;
end;
$function$;

create or replace function public.global_disconnect_integration(
  p_user_id uuid,
  p_workspace_id uuid,
  p_provider_key text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, global, public, vault
as $function$
declare
  v_secret_name text;
  v_updated boolean := false;
begin
  if not exists (
    select 1 from global.workspace_members
    where user_id = p_user_id and workspace_id = p_workspace_id
      and status = 'active' and role = 'owner'
  ) then
    raise exception 'WORKSPACE_OWNER_REQUIRED' using errcode = '42501';
  end if;

  select credential_secret_name into v_secret_name
  from global.integration_connections
  where workspace_id = p_workspace_id and provider_key = p_provider_key
  for update;

  update global.integration_connections
  set status = 'disabled',
      health_status = 'unknown',
      credential_secret_name = null,
      credential_expires_at = null,
      granted_scopes = '{}',
      verified_at = null,
      last_error_code = null,
      updated_at = now()
  where workspace_id = p_workspace_id and provider_key = p_provider_key;
  v_updated := found;

  if v_secret_name is not null then
    delete from vault.secrets where name = v_secret_name;
  end if;
  return v_updated;
end;
$function$;

revoke all on function public.global_list_integration_connections(uuid,uuid) from public, anon, authenticated;
revoke all on function public.global_save_integration_credentials(uuid,uuid,text,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.global_get_integration_credentials(uuid,text) from public, anon, authenticated;
revoke all on function public.global_record_integration_test(uuid,text,boolean,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.global_disconnect_integration(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.global_list_integration_connections(uuid,uuid) to service_role;
grant execute on function public.global_save_integration_credentials(uuid,uuid,text,text,text,jsonb) to service_role;
grant execute on function public.global_get_integration_credentials(uuid,text) to service_role;
grant execute on function public.global_record_integration_test(uuid,text,boolean,text,text,jsonb) to service_role;
grant execute on function public.global_disconnect_integration(uuid,uuid,text) to service_role;

commit;
