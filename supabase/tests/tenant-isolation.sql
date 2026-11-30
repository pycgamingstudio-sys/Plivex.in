-- Plivex live/disposable-database tenant-isolation regression probe.
-- Run as the database owner (for example, with Supabase SQL tooling).
-- All work is transaction-scoped and rolled back; no business rows are changed.

begin;

do $audit$
declare
  v_workspace_id uuid;
begin
  select id into v_workspace_id
  from global.workspaces
  order by created_at, id
  limit 1;

  if v_workspace_id is null then
    raise exception 'RLS_TEST_REQUIRES_AT_LEAST_ONE_GLOBAL_WORKSPACE';
  end if;

  perform set_config('test.plivex_rls_workspace_id', v_workspace_id::text, true);

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'global', 'storage')
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  ) then
    raise exception 'RLS_DISABLED_ON_EXPOSED_BUSINESS_TABLE';
  end if;

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'global')
      and c.relkind in ('r', 'p')
      and c.relrowsecurity
      and not exists (
        select 1 from pg_policies p
        where p.schemaname = n.nspname and p.tablename = c.relname
      )
      and (
        has_table_privilege('anon', c.oid, 'SELECT')
        or has_table_privilege('authenticated', c.oid, 'SELECT')
        or has_table_privilege('anon', c.oid, 'INSERT')
        or has_table_privilege('authenticated', c.oid, 'INSERT')
        or has_table_privilege('authenticated', c.oid, 'UPDATE')
        or has_table_privilege('authenticated', c.oid, 'DELETE')
      )
  ) then
    raise exception 'RLS_TABLE_WITHOUT_POLICY_HAS_CLIENT_TABLE_GRANTS';
  end if;

  if exists (
    select 1
    from pg_policies p
    where p.schemaname in ('public', 'global', 'storage')
      and (
        lower(replace(replace(trim(coalesce(p.qual, '')), '(', ''), ')', '')) = 'true'
        or lower(replace(replace(trim(coalesce(p.with_check, '')), '(', ''), ')', '')) = 'true'
      )
      and not (
        p.schemaname = 'public'
        and p.tablename in ('plan_limits', 'plan_features')
        and p.cmd = 'SELECT'
        and p.roles = array['authenticated']::name[]
      )
      and not (
        p.schemaname = 'global'
        and p.tablename = 'enterprise_rate_limits'
        and p.cmd = 'ALL'
        and p.roles = array['service_role']::name[]
      )
  ) then
    raise exception 'UNREVIEWED_UNCONDITIONAL_RLS_POLICY';
  end if;


  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'global')
      and c.relkind = 'v'
      and (
        has_table_privilege('anon', c.oid, 'SELECT')
        or has_table_privilege('authenticated', c.oid, 'SELECT')
      )
      and not ('security_invoker=true' = any(coalesce(c.reloptions, array[]::text[])))
  ) then
    raise exception 'CLIENT_ACCESSIBLE_VIEW_DOES_NOT_USE_SECURITY_INVOKER';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and 'anon'::name = any(roles)
  ) then
    raise exception 'ANON_HAS_STORAGE_POLICY';
  end if;

  if exists (
    select 1
    from storage.buckets
    where public is true
  ) then
    raise exception 'PUBLIC_STORAGE_BUCKET_FOUND';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (
        position('bucket_id' in lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))) = 0
        or position('has_ws_role' in lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))) = 0
      )
  ) then
    raise exception 'STORAGE_OBJECT_POLICY_MISSING_WORKSPACE_ROLE_BOUNDARY';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname in ('public', 'global', 'storage')
      and (
        lower(coalesce(qual, '')) like '%user_metadata%'
        or lower(coalesce(with_check, '')) like '%user_metadata%'
      )
  ) then
    raise exception 'USER_EDITABLE_METADATA_USED_FOR_RLS_AUTHORIZATION';
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ) then
    raise exception 'ANON_CAN_EXECUTE_PUBLIC_SECURITY_DEFINER_FUNCTION';
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')
      and (
        position('auth.uid' in lower(pg_get_functiondef(p.oid))) = 0
        or not exists (
          select 1
          from unnest(coalesce(p.proconfig, array[]::text[])) as cfg(setting)
          where setting like 'search_path=%'
        )
      )
  ) then
    raise exception 'AUTH_CALLABLE_SECURITY_DEFINER_MISSING_IDENTITY_OR_PINNED_SEARCH_PATH';
  end if;

  if has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
    or has_column_privilege('authenticated', 'public.profiles', 'workspace_id', 'UPDATE') then
    raise exception 'CLIENT_CAN_UPDATE_PROFILE_AUTHORIZATION_FIELDS';
  end if;
end;
$audit$;

-- Simulate a signed-in identity that is not a member of the selected real tenant.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);

do $tenant_isolation$
declare
  v_workspace_id uuid := current_setting('test.plivex_rls_workspace_id')::uuid;
begin
  if global.is_workspace_member(v_workspace_id) then
    raise exception 'NON_MEMBER_WAS_ACCEPTED_AS_WORKSPACE_MEMBER';
  end if;

  if exists (select 1 from global.clients where workspace_id = v_workspace_id) then
    raise exception 'NON_MEMBER_CAN_READ_ANOTHER_TENANTS_GLOBAL_CLIENTS';
  end if;

  if exists (select 1 from global.invoices where workspace_id = v_workspace_id) then
    raise exception 'NON_MEMBER_CAN_READ_ANOTHER_TENANTS_GLOBAL_INVOICES';
  end if;

  if exists (select 1 from public.clients) then
    raise exception 'NON_MEMBER_CAN_READ_LEGACY_PUBLIC_CLIENTS';
  end if;

  if exists (select 1 from public.invoices) then
    raise exception 'NON_MEMBER_CAN_READ_LEGACY_PUBLIC_INVOICES';
  end if;

  -- Supabase Storage metadata tables may have SQL grants for its service API,
  -- but their RLS-with-no-policy state must still deny direct client reads.
  if exists (select 1 from storage.buckets)
    or exists (select 1 from storage.buckets_analytics)
    or exists (select 1 from storage.buckets_vectors)
    or exists (select 1 from storage.s3_multipart_uploads)
    or exists (select 1 from storage.s3_multipart_uploads_parts)
    or exists (select 1 from storage.vector_indexes)
    or exists (select 1 from storage.objects) then
    raise exception 'NON_MEMBER_CAN_READ_STORAGE_METADATA_OR_OBJECTS';
  end if;
end;
$tenant_isolation$;

rollback;
