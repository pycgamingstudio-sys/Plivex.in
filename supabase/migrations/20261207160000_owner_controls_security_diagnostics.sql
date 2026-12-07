-- Read-only security posture diagnostics for the private Platform Owner Controls.
CREATE TABLE IF NOT EXISTS owner_controls.security_diagnostic_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('Verified healthy','Degraded','Failed')),
  details jsonb NOT NULL CHECK (jsonb_typeof(details)='object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_controls_security_diag_checked_idx
  ON owner_controls.security_diagnostic_runs (checked_at DESC);
ALTER TABLE owner_controls.security_diagnostic_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_controls.security_diagnostic_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON owner_controls.security_diagnostic_runs TO service_role;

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
  IF p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'Security diagnostic actor is required' USING ERRCODE='22023';
  END IF;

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
  VALUES(p_actor_user_id,'security_diagnostics_recorded','owner_dashboard','accepted',
    jsonb_build_object('status',v_status,'checkedAt',v_checked_at,'summary',v_details->'summary'));

  RETURN v_details;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_security_diagnostics_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
  SELECT COALESCE(
    (SELECT details || jsonb_build_object(
      'status',CASE WHEN checked_at < now() - interval '1 hour' THEN 'Stale' ELSE status END,
      'checkedAt',checked_at
    )
     FROM owner_controls.security_diagnostic_runs
     ORDER BY checked_at DESC LIMIT 1),
    jsonb_build_object('status','Untested','checkedAt',NULL,'summary',jsonb_build_object(
      'exposedTablesWithoutRls',0,'exposedSecurityDefinerFunctions',0,'securityDefinerFunctionsWithoutSearchPath',0
    ))
  );
$$;

REVOKE ALL ON FUNCTION public.owner_controls_run_security_diagnostics(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_run_security_diagnostics(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_security_diagnostics_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_security_diagnostics_overview() TO service_role;
