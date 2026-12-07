-- Persistent, read-only API authentication-boundary diagnostics for Platform Owner Controls.
-- Probes send no credentials and no business payloads; they must be rejected before any mutation.

CREATE TABLE IF NOT EXISTS owner_controls.api_diagnostic_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('passed','failed')),
  result_count integer NOT NULL CHECK (result_count = 6),
  passed_count integer NOT NULL CHECK (passed_count >= 0),
  failed_count integer NOT NULL CHECK (failed_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (passed_count + failed_count = result_count)
);

CREATE TABLE IF NOT EXISTS owner_controls.api_diagnostic_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES owner_controls.api_diagnostic_runs(id) ON DELETE CASCADE,
  function_name text NOT NULL CHECK (function_name IN (
    'save-invoice','global-invoices','global-quotations',
    'workspace-records','assistant-chat','owner-controls'
  )),
  status text NOT NULL CHECK (status IN ('passed','failed')),
  expected_behavior text NOT NULL CHECK (expected_behavior = 'reject unauthenticated request'),
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  duration_ms integer NOT NULL CHECK (duration_ms BETWEEN 0 AND 15000),
  response_class text NOT NULL CHECK (response_class IN (
    'gateway_auth_rejection','handler_auth_rejection','unexpected_response','network_error'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, function_name)
);

CREATE INDEX IF NOT EXISTS owner_controls_api_diag_runs_checked_idx
  ON owner_controls.api_diagnostic_runs (checked_at DESC);
CREATE INDEX IF NOT EXISTS owner_controls_api_diag_checks_run_idx
  ON owner_controls.api_diagnostic_checks (run_id);

ALTER TABLE owner_controls.api_diagnostic_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_controls.api_diagnostic_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_controls.api_diagnostic_runs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON owner_controls.api_diagnostic_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON owner_controls.api_diagnostic_runs TO service_role;
GRANT SELECT, INSERT ON owner_controls.api_diagnostic_checks TO service_role;

CREATE OR REPLACE FUNCTION public.owner_controls_record_api_diagnostics(
  p_checked_at timestamptz,
  p_results jsonb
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

  INSERT INTO owner_controls.audit_events(action,source,outcome,details)
  VALUES (
    'api_diagnostics_recorded','owner_dashboard','accepted',
    jsonb_build_object('runId',v_run_id,'passed',v_passed,'failed',v_failed)
  );

  RETURN jsonb_build_object(
    'runId',v_run_id,'checkedAt',p_checked_at,
    'status',CASE WHEN v_failed=0 THEN 'Verified healthy' ELSE 'Failed' END,
    'passedCount',v_passed,'failedCount',v_failed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_record_api_diagnostics(timestamptz,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_record_api_diagnostics(timestamptz,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.owner_controls_api_diagnostics_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
  SELECT jsonb_build_object(
    'run', (
      SELECT jsonb_build_object(
        'id', r.id,
        'checkedAt', r.checked_at,
        'status', CASE WHEN r.checked_at < now() - interval '1 hour' THEN 'Stale'
                       WHEN r.status='passed' THEN 'Verified healthy' ELSE 'Failed' END,
        'passedCount', r.passed_count,
        'failedCount', r.failed_count,
        'resultCount', r.result_count
      )
      FROM owner_controls.api_diagnostic_runs r
      ORDER BY r.checked_at DESC
      LIMIT 1
    ),
    'checks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'functionName', c.function_name,
        'status', c.status,
        'httpStatus', c.http_status,
        'durationMs', c.duration_ms,
        'responseClass', c.response_class
      ) ORDER BY c.function_name)
      FROM owner_controls.api_diagnostic_checks c
      WHERE c.run_id = (
        SELECT r.id FROM owner_controls.api_diagnostic_runs r
        ORDER BY r.checked_at DESC LIMIT 1
      )
    ), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.owner_controls_api_diagnostics_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_api_diagnostics_overview() TO service_role;
