-- Disposable-database integration test for Part 2 API cache vault.
-- Uses synthetic workspace IDs and deterministic fake provider payloads only.
do $$
declare
  v_workspace uuid := gen_random_uuid();
  v_quota_workspace uuid := gen_random_uuid();
  v_cache_key text := repeat('a',64);
  v_input_hash text := repeat('b',64);
  v_hash_old text := repeat('c',64);
  v_hash_new text := repeat('d',64);
  v_token uuid := gen_random_uuid();
  v_other_token uuid := gen_random_uuid();
  v_claimed boolean;
  v_hit boolean;
  v_changed boolean;
  v_unchanged_count bigint;
  v_hit_count bigint;
  v_previous jsonb;
  v_previous_hash text;
  v_response jsonb := jsonb_build_object('standard_rate',20,'country_code','GB');
  v_changed_response jsonb := jsonb_build_object('standard_rate',21,'country_code','GB');
  v_quota_count bigint;
begin
  -- Refresh lease is exclusive and can be released/reclaimed.
  select public.api_cache_vault_claim_refresh(v_workspace,'avatcado',v_cache_key,v_input_hash,v_token,30) into v_claimed;
  if v_claimed is distinct from true then raise exception 'Initial cache refresh lease was not claimed'; end if;
  select public.api_cache_vault_claim_refresh(v_workspace,'avatcado',v_cache_key,v_input_hash,v_other_token,30) into v_claimed;
  if v_claimed is distinct from false then raise exception 'Concurrent refresh lease was not rejected'; end if;

  -- First insert: value_changed=true, 30-day TTL, no previous payload.
  select value_changed,unchanged_refresh_count
    into v_changed,v_unchanged_count
    from public.api_cache_vault_store(v_workspace,'avatcado',v_cache_key,v_input_hash,v_response,v_hash_old,v_token);
  if v_changed is distinct from true or v_unchanged_count <> 0 then
    raise exception 'Initial cache store did not report a new value';
  end if;
  if not exists (
    select 1 from public.api_cache_vault
     where workspace_id=v_workspace and provider_key='avatcado' and cache_key=v_cache_key
       and response_payload=v_response and previous_payload is null
       and expires_at > now() + interval '29 days'
       and expires_at <= now() + interval '31 days'
  ) then raise exception 'Initial cache row or 30-day TTL is incorrect'; end if;

  -- Atomic hit increments only a fresh, populated cache row.
  select public.api_cache_vault_increment_hit(v_workspace,'avatcado',v_cache_key) into v_hit;
  if v_hit is distinct from true then raise exception 'Fresh cache hit was not counted'; end if;
  select hit_count into v_hit_count from public.api_cache_vault
   where workspace_id=v_workspace and provider_key='avatcado' and cache_key=v_cache_key;
  if v_hit_count <> 1 then raise exception 'Cache hit counter did not increment atomically'; end if;

  -- Same-value refresh retains the prior payload and records an unchanged cycle.
  v_token := gen_random_uuid();
  select public.api_cache_vault_claim_refresh(v_workspace,'avatcado',v_cache_key,v_input_hash,v_token,30) into v_claimed;
  if v_claimed is distinct from true then raise exception 'Same-value refresh lease was not claimed'; end if;
  select value_changed,unchanged_refresh_count
    into v_changed,v_unchanged_count
    from public.api_cache_vault_store(v_workspace,'avatcado',v_cache_key,v_input_hash,v_response,v_hash_old,v_token);
  if v_changed is distinct from false or v_unchanged_count <> 1 then
    raise exception 'Same-value refresh was not detected';
  end if;
  if not exists (
    select 1 from public.api_cache_vault
     where workspace_id=v_workspace and provider_key='avatcado' and cache_key=v_cache_key
       and previous_payload=v_response and previous_hash=v_hash_old
       and last_unchanged_at is not null
  ) then raise exception 'Unchanged refresh evidence was not retained'; end if;

  -- Changed refresh preserves the immediately previous response/hash.
  v_token := gen_random_uuid();
  select public.api_cache_vault_claim_refresh(v_workspace,'avatcado',v_cache_key,v_input_hash,v_token,30) into v_claimed;
  if v_claimed is distinct from true then raise exception 'Changed refresh lease was not claimed'; end if;
  select value_changed,unchanged_refresh_count
    into v_changed,v_unchanged_count
    from public.api_cache_vault_store(v_workspace,'avatcado',v_cache_key,v_input_hash,v_changed_response,v_hash_new,v_token);
  if v_changed is distinct from true or v_unchanged_count <> 0 then
    raise exception 'Changed refresh was not detected';
  end if;
  select previous_payload,previous_hash into v_previous,v_previous_hash
    from public.api_cache_vault
   where workspace_id=v_workspace and provider_key='avatcado' and cache_key=v_cache_key;
  if v_previous is distinct from v_response or v_previous_hash is distinct from v_hash_old then
    raise exception 'Changed refresh did not preserve previous payload and hash';
  end if;

  -- Expired entries are not counted as fresh hits.
  update public.api_cache_vault set expires_at=now()-interval '1 second'
   where workspace_id=v_workspace and provider_key='avatcado' and cache_key=v_cache_key;
  select public.api_cache_vault_increment_hit(v_workspace,'avatcado',v_cache_key) into v_hit;
  if v_hit is distinct from false then raise exception 'Expired cache row was counted as a fresh hit'; end if;

  -- Monthly quota reservation is atomic and refuses a reservation at the cap.
  select public.api_usage_monthly_reserve(v_quota_workspace,'rel_tax',2) into v_claimed;
  if v_claimed is distinct from true then raise exception 'First monthly quota reservation failed'; end if;
  select public.api_usage_monthly_reserve(v_quota_workspace,'rel_tax',2) into v_claimed;
  if v_claimed is distinct from true then raise exception 'Second monthly quota reservation failed'; end if;
  select public.api_usage_monthly_reserve(v_quota_workspace,'rel_tax',2) into v_claimed;
  if v_claimed is distinct from false then raise exception 'Monthly API quota cap was not enforced'; end if;
  select request_count into v_quota_count from public.api_usage_monthly
   where workspace_id=v_quota_workspace and provider_key='rel_tax' and month_start=date_trunc('month',now())::date;
  if v_quota_count <> 2 then raise exception 'Monthly API usage count is incorrect'; end if;

  -- All cache, usage and incident tables are RLS-enabled and inaccessible to browser roles.
  if not (select relrowsecurity from pg_class where oid='public.api_cache_vault'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.api_usage_monthly'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.api_cache_incidents'::regclass) then
    raise exception 'One or more API cache tables have RLS disabled';
  end if;
  if has_table_privilege('anon','public.api_cache_vault','SELECT')
     or has_table_privilege('authenticated','public.api_cache_vault','SELECT')
     or has_table_privilege('anon','public.api_usage_monthly','SELECT')
     or has_table_privilege('authenticated','public.api_usage_monthly','SELECT')
     or has_table_privilege('anon','public.api_cache_incidents','SELECT')
     or has_table_privilege('authenticated','public.api_cache_incidents','SELECT')
     or not has_table_privilege('service_role','public.api_cache_vault','SELECT')
     or not has_table_privilege('service_role','public.api_usage_monthly','SELECT')
     or not has_table_privilege('service_role','public.api_cache_incidents','SELECT') then
    raise exception 'API cache table grants are not service-role-only';
  end if;
  if has_function_privilege('authenticated','public.api_cache_vault_increment_hit(uuid,text,text)','EXECUTE')
     or has_function_privilege('authenticated','public.api_usage_monthly_reserve(uuid,text,bigint)','EXECUTE')
     or has_function_privilege('authenticated','public.api_cache_vault_claim_refresh(uuid,text,text,text,uuid,integer)','EXECUTE')
     or has_function_privilege('authenticated','public.api_cache_vault_release_refresh(uuid,text,text,uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.api_cache_vault_store(uuid,text,text,text,jsonb,text,uuid)','EXECUTE')
     or not has_function_privilege('service_role','public.api_cache_vault_increment_hit(uuid,text,text)','EXECUTE')
     or not has_function_privilege('service_role','public.api_usage_monthly_reserve(uuid,text,bigint)','EXECUTE')
     or not has_function_privilege('service_role','public.api_cache_vault_claim_refresh(uuid,text,text,text,uuid,integer)','EXECUTE')
     or not has_function_privilege('service_role','public.api_cache_vault_release_refresh(uuid,text,text,uuid)','EXECUTE')
     or not has_function_privilege('service_role','public.api_cache_vault_store(uuid,text,text,text,jsonb,text,uuid)','EXECUTE') then
    raise exception 'API cache RPC grants are not service-role-only';
  end if;

  delete from public.api_cache_vault where workspace_id in (v_workspace,v_quota_workspace);
  delete from public.api_usage_monthly where workspace_id in (v_workspace,v_quota_workspace);
  raise notice 'Part 2 API cache vault integration tests passed';
end;
$$;
