-- Permit the OIDC-verified GitHub Actions diagnostics runner to record system checks.
-- Automated evidence uses a NULL actor and is attributed to github_actions, never impersonating the owner.
-- All three RPCs remain service_role-only; no browser role gains execution rights.

CREATE OR REPLACE FUNCTION public.owner_controls_record_api_diagnostics(
  p_checked_at timestamptz,
  p_results jsonb,
  p_actor_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
DECLARE
  v_run_id uuid;
  v_item jsonb;
  v_name text;
  v_status text;
  v_http_status integer;
  v_duration integer;
  v_response_class text;
  v_passed integer := 0;
  v_failed integer := 0;
  v_expected text[] := ARRAY[
    'save-invoice','global-invoices','global-quotations',
    'workspace-records','assistant-chat','owner-controls'
  ];
  v_seen text[] := ARRAY[]::text[];
BEGIN
  IF p_checked_at IS NULL OR p_checked_at > now() + interval '5 minutes'
     OR p_checked_at < now() - interval '30 minutes'
     OR jsonb_typeof(p_results) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_results) <> 6 THEN
    RAISE EXCEPTION 'Invalid API diagnostic report' USING ERRCODE='22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_results)
  LOOP
    v_name := v_item->>'functionName';
    v_status := v_item->>'status';
    v_http_status := NULLIF(v_item->>'httpStatus','')::integer;
    v_duration := (v_item->>'durationMs')::integer;
    v_response_class := v_item->>'responseClass';
    IF v_name IS NULL OR NOT (v_name = ANY(v_expected)) OR v_name = ANY(v_seen)
       OR v_status IS NULL OR v_status NOT IN ('passed','failed')
       OR v_http_status IS NULL OR v_http_status < 100 OR v_http_status > 599
       OR v_duration IS NULL OR v_duration < 0 OR v_duration > 15000
       OR v_response_class IS NULL OR v_response_class NOT IN (
         'gateway_auth_rejection','handler_auth_rejection','unexpected_response','network_error'
       )
       OR (v_status = 'passed' AND (v_http_status NOT IN (401,403)
           OR v_response_class NOT IN ('gateway_auth_rejection','handler_auth_rejection')))
       OR (v_status = 'failed' AND v_response_class IN ('gateway_auth_rejection','handler_auth_rejection')) THEN
      RAISE EXCEPTION 'Invalid API diagnostic check' USING ERRCODE='22023';
    END IF;
    v_seen := array_append(v_seen, v_name);
    IF v_status = 'passed' THEN v_passed := v_passed + 1; ELSE v_failed := v_failed + 1; END IF;
  END LOOP;

  IF NOT (v_expected <@ v_seen AND v_seen <@ v_expected) THEN
    RAISE EXCEPTION 'Incomplete API diagnostic set' USING ERRCODE='22023';
  END IF;

  INSERT INTO owner_controls.api_diagnostic_runs(
    checked_at,status,result_count,passed_count,failed_count
  ) VALUES (
    p_checked_at, CASE WHEN v_failed=0 THEN 'passed' ELSE 'failed' END,
    6,v_passed,v_failed
  ) RETURNING id INTO v_run_id;

  INSERT INTO owner_controls.api_diagnostic_checks(
    run_id,function_name,status,expected_behavior,http_status,duration_ms,response_class
  )
  SELECT v_run_id,
    item->>'functionName',
    item->>'status',
    'reject unauthenticated request',
    (item->>'httpStatus')::integer,
    (item->>'durationMs')::integer,
    item->>'responseClass'
  FROM jsonb_array_elements(p_results) AS elements(item);

  UPDATE owner_controls.module_registry
  SET status = CASE WHEN v_failed=0 THEN 'Verified healthy' ELSE 'Failed' END,
      summary = format(
        'Unauthenticated API boundary probes: %s of 6 protected Edge Functions rejected requests as expected. This does not verify authenticated business operations.',
        v_passed
      ),
      last_checked_at = p_checked_at,
      updated_at = now()
  WHERE module_key = 'api-diagnostics';

  INSERT INTO owner_controls.audit_events(actor_user_id,action,source,outcome,details)
  VALUES (
    p_actor_user_id,'api_diagnostics_recorded',CASE WHEN p_actor_user_id IS NULL THEN 'github_actions' ELSE 'owner_dashboard' END,'accepted',
    jsonb_build_object('runId',v_run_id,'passed',v_passed,'failed',v_failed)
  );

  RETURN jsonb_build_object(
    'runId',v_run_id,'checkedAt',p_checked_at,
    'status',CASE WHEN v_failed=0 THEN 'Verified healthy' ELSE 'Failed' END,
    'passedCount',v_passed,'failedCount',v_failed
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_run_database_diagnostics(p_actor_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
DECLARE
  v_checked_at timestamptz := now();
  v_db_size bigint;
  v_active_connections integer;
  v_max_connections integer;
  v_migration_count integer := 0;
  v_latest_migration text;
  v_rls_inventory jsonb := '[]'::jsonb;
  v_expected_count integer := 12;
  v_rls_ok boolean := false;
  v_status text;
  v_details jsonb;
BEGIN
  v_db_size := pg_database_size(current_database());
  SELECT count(*)::integer INTO v_active_connections FROM pg_stat_activity;
  SELECT setting::integer INTO v_max_connections FROM pg_settings WHERE name='max_connections';

  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    EXECUTE 'SELECT count(*)::integer, max(version) FROM supabase_migrations.schema_migrations'
      INTO v_migration_count, v_latest_migration;
  END IF;

  WITH expected(schema_name,table_name) AS (
    VALUES
      ('public','invoices'),('public','invoice_items'),('public','clients'),
      ('public','quotations'),('public','subscriptions'),('public','workspace_members'),
      ('public','workspace_settings'),('public','payment_logs'),
      ('global','invoices'),('global','invoice_items'),('global','clients'),
      ('global','workspaces')
  )
  SELECT
    count(*) FILTER (WHERE c.oid IS NOT NULL)::integer,
    bool_and(c.oid IS NOT NULL AND c.relrowsecurity),
    COALESCE(jsonb_agg(jsonb_build_object(
      'schema',e.schema_name,
      'table',e.table_name,
      'exists',c.oid IS NOT NULL,
      'rlsEnabled',COALESCE(c.relrowsecurity,false),
      'forceRls',COALESCE(c.relforcerowsecurity,false),
      'totalBytes',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_total_relation_size(c.oid) END
    ) ORDER BY e.schema_name,e.table_name),'[]'::jsonb)
  INTO v_expected_count, v_rls_ok, v_rls_inventory
  FROM expected e
  LEFT JOIN pg_namespace n ON n.nspname=e.schema_name
  LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name AND c.relkind='r';

  v_status := CASE
    WHEN v_migration_count = 0 OR NOT COALESCE(v_rls_ok,false) THEN 'Failed'
    WHEN v_max_connections > 0 AND v_active_connections::numeric / v_max_connections >= 0.8 THEN 'Degraded'
    ELSE 'Verified healthy'
  END;

  v_details := jsonb_build_object(
    'checkedAt',v_checked_at,
    'status',v_status,
    'database',jsonb_build_object(
      'name',current_database(),
      'sizeBytes',v_db_size,
      'activeConnections',v_active_connections,
      'maxConnections',v_max_connections,
      'connectionUtilization',CASE WHEN v_max_connections > 0 THEN round(v_active_connections::numeric / v_max_connections,4) ELSE NULL END
    ),
    'migrations',jsonb_build_object('count',v_migration_count,'latestVersion',v_latest_migration),
    'tenantTableRls',jsonb_build_object(
      'expectedTables',12,
      'verifiedTables',(SELECT count(*) FROM jsonb_array_elements(v_rls_inventory) AS entries(item) WHERE (item->>'exists')::boolean AND (item->>'rlsEnabled')::boolean),
      'allEnabled',COALESCE(v_rls_ok,false),
      'inventory',v_rls_inventory
    ),
    'checks',jsonb_build_array(
      jsonb_build_object('key','database-connectivity','status','Verified healthy','summary','Database diagnostics query executed successfully.'),
      jsonb_build_object('key','migration-tracking','status',CASE WHEN v_migration_count > 0 THEN 'Verified healthy' ELSE 'Failed' END,'summary',format('%s applied migration records; latest %s.',v_migration_count,COALESCE(v_latest_migration,'unavailable'))),
      jsonb_build_object('key','tenant-table-rls','status',CASE WHEN COALESCE(v_rls_ok,false) THEN 'Verified healthy' ELSE 'Failed' END,'summary',format('RLS enabled on %s of 12 required tenant tables.',(SELECT count(*) FROM jsonb_array_elements(v_rls_inventory) AS entries(item) WHERE (item->>'exists')::boolean AND (item->>'rlsEnabled')::boolean))),
      jsonb_build_object('key','connection-capacity','status',CASE WHEN v_max_connections > 0 AND v_active_connections::numeric / v_max_connections >= 0.8 THEN 'Degraded' ELSE 'Verified healthy' END,'summary',format('%s of %s database connections in use.',v_active_connections,v_max_connections))
    )
  );

  INSERT INTO owner_controls.database_diagnostic_runs(checked_at,status,details)
  VALUES(v_checked_at,v_status,v_details);

  UPDATE owner_controls.module_registry
  SET status=v_status,
      summary=format('Read-only database diagnostics: %s migration records; RLS enabled on %s of 12 required tenant tables. This checks RLS configuration, not full tenant-isolation policy behavior.',
        v_migration_count,
        (SELECT count(*) FROM jsonb_array_elements(v_rls_inventory) AS entries(item) WHERE (item->>'exists')::boolean AND (item->>'rlsEnabled')::boolean)
      ),
      last_checked_at=v_checked_at,
      updated_at=now()
  WHERE module_key='database-inspector';

  INSERT INTO owner_controls.audit_events(actor_user_id,action,source,outcome,details)
  VALUES(p_actor_user_id,'database_diagnostics_recorded',CASE WHEN p_actor_user_id IS NULL THEN 'github_actions' ELSE 'owner_dashboard' END,'accepted',
    jsonb_build_object('status',v_status,'checkedAt',v_checked_at));

  RETURN v_details;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_run_security_diagnostics(p_actor_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
DECLARE
  v_checked_at timestamptz := now();
  v_exposed_tables jsonb := '[]'::jsonb;
  v_unsafe_definers jsonb := '[]'::jsonb;
  v_exposed_definer_count integer := 0;
  v_exposed_table_count integer := 0;
  v_unsafe_definer_count integer := 0;
  v_status text;
  v_details jsonb;
BEGIN

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'schema',n.nspname,
    'table',c.relname,
    'rlsEnabled',c.relrowsecurity,
    'anonSelect',has_table_privilege('anon',c.oid,'SELECT'),
    'authenticatedSelect',has_table_privilege('authenticated',c.oid,'SELECT'),
    'anonInsert',has_table_privilege('anon',c.oid,'INSERT'),
    'authenticatedInsert',has_table_privilege('authenticated',c.oid,'INSERT'),
    'anonUpdate',has_table_privilege('anon',c.oid,'UPDATE'),
    'authenticatedUpdate',has_table_privilege('authenticated',c.oid,'UPDATE'),
    'anonDelete',has_table_privilege('anon',c.oid,'DELETE'),
    'authenticatedDelete',has_table_privilege('authenticated',c.oid,'DELETE')
  ) ORDER BY n.nspname,c.relname),'[]'::jsonb)
  INTO v_exposed_tables
  FROM pg_class c
  JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind='r'
    AND n.nspname IN ('public','global')
    AND NOT c.relrowsecurity
    AND (
      has_table_privilege('anon',c.oid,'SELECT')
      OR has_table_privilege('authenticated',c.oid,'SELECT')
      OR has_table_privilege('anon',c.oid,'INSERT')
      OR has_table_privilege('authenticated',c.oid,'INSERT')
      OR has_table_privilege('anon',c.oid,'UPDATE')
      OR has_table_privilege('authenticated',c.oid,'UPDATE')
      OR has_table_privilege('anon',c.oid,'DELETE')
      OR has_table_privilege('authenticated',c.oid,'DELETE')
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'schema',n.nspname,
    'function',p.proname,
    'identityArguments',pg_get_function_identity_arguments(p.oid),
    'hasSearchPath',EXISTS (
      SELECT 1 FROM unnest(COALESCE(p.proconfig,ARRAY[]::text[])) AS config(setting)
      WHERE setting ILIKE 'search_path=%'
    ),
    'callableByAnon',has_function_privilege('anon',p.oid,'EXECUTE'),
    'callableByAuthenticated',has_function_privilege('authenticated',p.oid,'EXECUTE')
  ) ORDER BY n.nspname,p.proname),'[]'::jsonb),
  count(*)::integer,
  count(*) FILTER (WHERE NOT EXISTS (
    SELECT 1 FROM unnest(COALESCE(p.proconfig,ARRAY[]::text[])) AS config(setting)
    WHERE setting ILIKE 'search_path=%'
  ))::integer
  INTO v_unsafe_definers,v_exposed_definer_count,v_unsafe_definer_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE p.prosecdef
    AND n.nspname IN ('public','global')
    AND (has_function_privilege('anon',p.oid,'EXECUTE')
      OR has_function_privilege('authenticated',p.oid,'EXECUTE'));

  v_exposed_table_count := jsonb_array_length(v_exposed_tables);
  v_status := CASE
    WHEN v_exposed_table_count > 0 OR v_unsafe_definer_count > 0 THEN 'Failed'
    WHEN v_exposed_definer_count > 0 THEN 'Degraded'
    ELSE 'Verified healthy'
  END;

  v_details := jsonb_build_object(
    'checkedAt',v_checked_at,
    'status',v_status,
    'exposedTablesWithoutRls',v_exposed_tables,
    'exposedSecurityDefinerFunctions',v_unsafe_definers,
    'summary',jsonb_build_object(
      'exposedTablesWithoutRls',v_exposed_table_count,
      'exposedSecurityDefinerFunctions',v_exposed_definer_count,
      'securityDefinerFunctionsWithoutSearchPath',v_unsafe_definer_count
    ),
    'scope',jsonb_build_array(
      'Public/global tables with direct anon/authenticated privileges and RLS disabled',
      'SECURITY DEFINER functions executable by anon/authenticated roles without an explicit search_path'
    )
  );

  INSERT INTO owner_controls.security_diagnostic_runs(checked_at,status,details)
  VALUES(v_checked_at,v_status,v_details);

  UPDATE owner_controls.module_registry
  SET status=v_status,
      summary=format('Read-only security audit: %s exposed tables without RLS; %s exposed SECURITY DEFINER functions; %s exposed definer functions missing search_path. No automatic changes were made.',
        v_exposed_table_count,v_exposed_definer_count,v_unsafe_definer_count),
      last_checked_at=v_checked_at,
      updated_at=now()
  WHERE module_key='security-operations-center';

  INSERT INTO owner_controls.audit_events(actor_user_id,action,source,outcome,details)
  VALUES(p_actor_user_id,'security_diagnostics_recorded',CASE WHEN p_actor_user_id IS NULL THEN 'github_actions' ELSE 'owner_dashboard' END,'accepted',
    jsonb_build_object('status',v_status,'checkedAt',v_checked_at,'summary',v_details->'summary'));

  RETURN v_details;
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_record_api_diagnostics(timestamptz,jsonb,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_record_api_diagnostics(timestamptz,jsonb,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_run_database_diagnostics(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_run_database_diagnostics(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_run_security_diagnostics(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_run_security_diagnostics(uuid) TO service_role;
