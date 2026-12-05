-- Private, additive evidence storage for Plivex Controls.
-- No customer/workspace tables are altered by this migration.

CREATE SCHEMA IF NOT EXISTS owner_controls;
REVOKE ALL ON SCHEMA owner_controls FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS owner_controls.scan_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_type text NOT NULL CHECK (scan_type IN ('public_http')),
  source text NOT NULL CHECK (source IN ('github_actions')),
  checked_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('passed', 'failed')),
  result_count integer NOT NULL CHECK (result_count >= 0),
  passed_count integer NOT NULL CHECK (passed_count >= 0),
  failed_count integer NOT NULL CHECK (failed_count >= 0),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(summary) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (passed_count + failed_count = result_count)
);
CREATE INDEX IF NOT EXISTS owner_controls_scan_runs_checked_at_idx ON owner_controls.scan_runs (checked_at DESC);

CREATE TABLE IF NOT EXISTS owner_controls.scan_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES owner_controls.scan_runs(id) ON DELETE CASCADE,
  check_key text NOT NULL,
  department text NOT NULL,
  status text NOT NULL CHECK (status IN ('passed', 'failed')),
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  duration_ms integer NOT NULL CHECK (duration_ms BETWEEN 0 AND 60000),
  reason text,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, check_key)
);
CREATE INDEX IF NOT EXISTS owner_controls_scan_checks_run_idx ON owner_controls.scan_checks (run_id);

CREATE TABLE IF NOT EXISTS owner_controls.incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_key text NOT NULL,
  title text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  status text NOT NULL CHECK (status IN ('open', 'acknowledged', 'resolved')),
  occurrences integer NOT NULL DEFAULT 1 CHECK (occurrences > 0),
  first_seen_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  resolved_at timestamptz,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS owner_controls_one_active_incident_per_check_idx
  ON owner_controls.incidents (check_key) WHERE status IN ('open', 'acknowledged');
CREATE INDEX IF NOT EXISTS owner_controls_incidents_status_idx ON owner_controls.incidents (status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS owner_controls.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  source text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('accepted', 'rejected', 'failed')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE owner_controls.scan_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_controls.scan_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_controls.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_controls.audit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA owner_controls FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.owner_controls_ingest_public_scan(p_report jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
DECLARE
  v_run_id uuid;
  v_checked_at timestamptz;
  v_item jsonb;
  v_path text;
  v_status text;
  v_http_status integer;
  v_duration_ms integer;
  v_reason text;
  v_result_count integer;
  v_passed_count integer := 0;
  v_failed_count integer := 0;
BEGIN
  IF jsonb_typeof(p_report) IS DISTINCT FROM 'object'
     OR p_report->>'scope' IS DISTINCT FROM 'public HTTP availability only'
     OR jsonb_typeof(p_report->'results') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid public availability report' USING ERRCODE = '22023';
  END IF;
  v_checked_at := (p_report->>'checkedAt')::timestamptz;
  v_result_count := jsonb_array_length(p_report->'results');
  IF v_checked_at IS NULL OR v_checked_at > now() + interval '5 minutes'
     OR v_checked_at < now() - interval '7 days' OR v_result_count <> 9 THEN
    RAISE EXCEPTION 'Invalid public availability result count' USING ERRCODE = '22023';
  END IF;

  SELECT
    count(*) FILTER (WHERE value->>'status' = 'passed')::integer,
    count(*) FILTER (WHERE value->>'status' = 'failed')::integer
  INTO v_passed_count, v_failed_count
  FROM jsonb_array_elements(p_report->'results');

  INSERT INTO owner_controls.scan_runs (
    scan_type, source, checked_at, status, result_count, passed_count, failed_count, summary
  ) VALUES (
    'public_http', 'github_actions', v_checked_at,
    CASE WHEN v_failed_count = 0 THEN 'passed' ELSE 'failed' END,
    v_result_count, v_passed_count, v_failed_count,
    jsonb_build_object('scope', 'public HTTP availability only', 'passed', v_passed_count, 'failed', v_failed_count)
  ) RETURNING id INTO v_run_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_report->'results')
  LOOP
    v_path := v_item->>'path';
    v_status := v_item->>'status';
    v_http_status := NULLIF(v_item->>'httpStatus', '')::integer;
    v_duration_ms := (v_item->>'durationMs')::integer;
    v_reason := NULLIF(v_item->>'reason', '');
    IF v_path IS NULL OR v_path NOT IN (
      '/', '/pricing', '/features', '/about', '/login', '/register',
      '/privacy-policy', '/terms-of-service', '/contact-us'
    ) OR v_status IS NULL OR v_status NOT IN ('passed', 'failed')
      OR v_duration_ms IS NULL OR v_duration_ms < 0 OR v_duration_ms > 60000
      OR (v_http_status IS NOT NULL AND (v_http_status < 100 OR v_http_status > 599))
      OR (v_reason IS NOT NULL AND v_reason <> 'network_or_timeout') THEN
      RAISE EXCEPTION 'Invalid public availability check' USING ERRCODE = '22023';
    END IF;

    INSERT INTO owner_controls.scan_checks (
      run_id, check_key, department, status, http_status, duration_ms, reason, evidence
    ) VALUES (
      v_run_id, v_path, 'Live System Health', v_status, v_http_status,
      v_duration_ms, v_reason, jsonb_build_object('path', v_path, 'status', v_status)
    );

    IF v_status = 'passed' THEN
      UPDATE owner_controls.incidents
        SET status = 'resolved', resolved_at = now(), last_seen_at = v_checked_at
        WHERE check_key = v_path AND status IN ('open', 'acknowledged');
    ELSE
      INSERT INTO owner_controls.incidents (
        check_key, title, severity, status, first_seen_at, last_seen_at, details
      ) VALUES (
        v_path, 'Public route availability check failed: ' || v_path,
        'high', 'open', v_checked_at, v_checked_at,
        jsonb_build_object('httpStatus', v_http_status, 'reason', v_reason)
      )
      ON CONFLICT (check_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET
        last_seen_at = EXCLUDED.last_seen_at,
        occurrences = owner_controls.incidents.occurrences + 1,
        details = EXCLUDED.details;
    END IF;
  END LOOP;

  INSERT INTO owner_controls.audit_events (action, source, outcome, details)
  VALUES ('public_scan_ingested', 'github_actions', 'accepted',
    jsonb_build_object('runId', v_run_id, 'passed', v_passed_count, 'failed', v_failed_count));
  RETURN v_run_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_overview()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
DECLARE
  v_latest owner_controls.scan_runs%ROWTYPE;
  v_open_incidents integer;
  v_status text;
  v_summary text;
  v_recent_checks jsonb := '[]'::jsonb;
  v_incidents jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_latest FROM owner_controls.scan_runs ORDER BY checked_at DESC LIMIT 1;
  SELECT count(*)::integer INTO v_open_incidents
    FROM owner_controls.incidents WHERE status IN ('open', 'acknowledged');

  IF v_latest.id IS NULL THEN
    RETURN jsonb_build_object(
      'monitoringEnabled', false, 'evidenceConnected', true, 'lastRunAt', NULL,
      'openIncidents', v_open_incidents, 'recentChecks', '[]'::jsonb,
      'incidents', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'checkKey', i.check_key, 'title', i.title, 'severity', i.severity,
        'status', i.status, 'occurrences', i.occurrences, 'firstSeenAt', i.first_seen_at,
        'lastSeenAt', i.last_seen_at
      ) ORDER BY i.last_seen_at DESC) FROM owner_controls.incidents i WHERE i.status IN ('open', 'acknowledged')), '[]'::jsonb),
      'moduleStatuses', '{}'::jsonb, 'moduleSummaries', '{}'::jsonb
    );
  END IF;

  v_status := CASE
    WHEN v_latest.checked_at < now() - interval '1 hour' THEN 'Stale'
    WHEN v_latest.status = 'passed' THEN 'Verified healthy'
    ELSE 'Failed'
  END;
  v_summary := format(
    'GitHub Actions public HTTP scan: %s passed, %s failed of %s routes. Last checked %s.',
    v_latest.passed_count, v_latest.failed_count, v_latest.result_count, v_latest.checked_at
  );
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'path', c.check_key, 'status', c.status, 'httpStatus', c.http_status,
    'durationMs', c.duration_ms, 'reason', c.reason
  ) ORDER BY c.check_key), '[]'::jsonb)
  INTO v_recent_checks
  FROM owner_controls.scan_checks c WHERE c.run_id = v_latest.id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', i.id, 'checkKey', i.check_key, 'title', i.title, 'severity', i.severity,
    'status', i.status, 'occurrences', i.occurrences, 'firstSeenAt', i.first_seen_at,
    'lastSeenAt', i.last_seen_at
  ) ORDER BY i.last_seen_at DESC), '[]'::jsonb)
  INTO v_incidents
  FROM (SELECT * FROM owner_controls.incidents WHERE status IN ('open', 'acknowledged') ORDER BY last_seen_at DESC LIMIT 50) i;

  RETURN jsonb_build_object(
    'monitoringEnabled', v_latest.checked_at >= now() - interval '1 hour',
    'evidenceConnected', true,
    'lastRunAt', v_latest.checked_at,
    'openIncidents', v_open_incidents,
    'recentChecks', v_recent_checks,
    'incidents', v_incidents,
    'moduleStatuses', jsonb_build_object('Live System Health', v_status),
    'moduleSummaries', jsonb_build_object('Live System Health', v_summary)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_ingest_public_scan(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.owner_controls_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_ingest_public_scan(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.owner_controls_overview() TO service_role;
