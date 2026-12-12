-- Persistent desktop/mobile browser rendering evidence for the private owner dashboard.
CREATE TABLE IF NOT EXISTS owner_controls.browser_scan_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_at timestamptz NOT NULL,
  browser text NOT NULL CHECK (browser='chromium'),
  status text NOT NULL CHECK (status IN ('passed','failed')),
  result_count integer NOT NULL CHECK (result_count=18),
  passed_count integer NOT NULL CHECK (passed_count BETWEEN 0 AND 18),
  failed_count integer NOT NULL CHECK (failed_count BETWEEN 0 AND 18),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (passed_count + failed_count = result_count)
);
CREATE TABLE IF NOT EXISTS owner_controls.browser_scan_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES owner_controls.browser_scan_runs(id) ON DELETE CASCADE,
  route text NOT NULL CHECK (route IN (
    '/','/pricing','/features','/about','/login','/register',
    '/privacy-policy','/terms-of-service','/contact-us'
  )),
  viewport text NOT NULL CHECK (viewport IN ('desktop','mobile')),
  status text NOT NULL CHECK (status IN ('passed','failed')),
  http_status integer NOT NULL CHECK (http_status BETWEEN 100 AND 599),
  duration_ms integer NOT NULL CHECK (duration_ms BETWEEN 0 AND 60000),
  title_present boolean NOT NULL,
  body_visible boolean NOT NULL,
  page_errors integer NOT NULL CHECK (page_errors BETWEEN 0 AND 1000),
  failed_assets integer NOT NULL CHECK (failed_assets BETWEEN 0 AND 1000),
  horizontal_overflow boolean NOT NULL,
  reason text CHECK (reason IS NULL OR reason='navigation_or_render_timeout'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id,route,viewport)
);
CREATE INDEX IF NOT EXISTS owner_controls_browser_runs_checked_idx
  ON owner_controls.browser_scan_runs(checked_at DESC);
CREATE INDEX IF NOT EXISTS owner_controls_browser_checks_run_idx
  ON owner_controls.browser_scan_checks(run_id);
ALTER TABLE owner_controls.browser_scan_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_controls.browser_scan_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_controls.browser_scan_runs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON owner_controls.browser_scan_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON owner_controls.browser_scan_runs TO service_role;
GRANT SELECT, INSERT ON owner_controls.browser_scan_checks TO service_role;

CREATE OR REPLACE FUNCTION public.owner_controls_ingest_browser_scan(p_report jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
DECLARE
  v_checked_at timestamptz;
  v_run_id uuid;
  v_item jsonb;
  v_route text;
  v_viewport text;
  v_status text;
  v_http integer;
  v_duration integer;
  v_title boolean;
  v_body boolean;
  v_page_errors integer;
  v_failed_assets integer;
  v_overflow boolean;
  v_reason text;
  v_passed integer := 0;
  v_failed integer := 0;
  v_seen text[] := ARRAY[]::text[];
  v_key text;
  v_expected text[] := ARRAY[
    '/:desktop','/pricing:desktop','/features:desktop','/about:desktop','/login:desktop','/register:desktop','/privacy-policy:desktop','/terms-of-service:desktop','/contact-us:desktop',
    '/:mobile','/pricing:mobile','/features:mobile','/about:mobile','/login:mobile','/register:mobile','/privacy-policy:mobile','/terms-of-service:mobile','/contact-us:mobile'
  ];
BEGIN
  IF jsonb_typeof(p_report) IS DISTINCT FROM 'object'
    OR p_report->>'scope' IS DISTINCT FROM 'public browser rendering and asset checks'
    OR p_report->>'browser' IS DISTINCT FROM 'chromium'
    OR jsonb_typeof(p_report->'results') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_report->'results') <> 18 THEN
    RAISE EXCEPTION 'Invalid browser scan report' USING ERRCODE='22023';
  END IF;
  v_checked_at := (p_report->>'checkedAt')::timestamptz;
  IF v_checked_at IS NULL OR v_checked_at > now()+interval '5 minutes'
    OR v_checked_at < now()-interval '7 days' THEN
    RAISE EXCEPTION 'Invalid browser scan timestamp' USING ERRCODE='22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_report->'results')
  LOOP
    v_route := v_item->>'path';
    v_viewport := v_item->>'viewport';
    v_key := v_route || ':' || v_viewport;
    v_status := v_item->>'status';
    v_http := (v_item->>'httpStatus')::integer;
    v_duration := (v_item->>'durationMs')::integer;
    v_title := (v_item->>'titlePresent')::boolean;
    v_body := (v_item->>'bodyVisible')::boolean;
    v_page_errors := (v_item->>'pageErrors')::integer;
    v_failed_assets := (v_item->>'failedAssets')::integer;
    v_overflow := (v_item->>'horizontalOverflow')::boolean;
    v_reason := NULLIF(v_item->>'reason','');
    IF NOT (v_key=ANY(v_expected)) OR v_key=ANY(v_seen)
      OR v_status NOT IN ('passed','failed')
      OR v_http IS NULL OR v_http<100 OR v_http>599
      OR v_duration IS NULL OR v_duration<0 OR v_duration>60000
      OR v_title IS NULL OR v_body IS NULL
      OR v_page_errors IS NULL OR v_page_errors<0 OR v_page_errors>1000
      OR v_failed_assets IS NULL OR v_failed_assets<0 OR v_failed_assets>1000
      OR v_overflow IS NULL
      OR (v_reason IS NOT NULL AND v_reason<>'navigation_or_render_timeout')
      OR ((v_status='passed') <> (v_http>=200 AND v_http<400 AND v_title AND v_body
          AND v_page_errors=0 AND v_failed_assets=0 AND NOT v_overflow AND v_reason IS NULL)) THEN
      RAISE EXCEPTION 'Invalid browser scan check' USING ERRCODE='22023';
    END IF;
    v_seen := array_append(v_seen,v_key);
    IF v_status='passed' THEN v_passed:=v_passed+1; ELSE v_failed:=v_failed+1; END IF;
  END LOOP;
  IF NOT (v_expected<@v_seen AND v_seen<@v_expected) THEN
    RAISE EXCEPTION 'Incomplete desktop/mobile browser matrix' USING ERRCODE='22023';
  END IF;

  INSERT INTO owner_controls.browser_scan_runs(checked_at,browser,status,result_count,passed_count,failed_count)
  VALUES(v_checked_at,'chromium',CASE WHEN v_failed=0 THEN 'passed' ELSE 'failed' END,18,v_passed,v_failed)
  RETURNING id INTO v_run_id;

  INSERT INTO owner_controls.browser_scan_checks(
    run_id,route,viewport,status,http_status,duration_ms,title_present,body_visible,
    page_errors,failed_assets,horizontal_overflow,reason
  )
  SELECT v_run_id,item->>'path',item->>'viewport',item->>'status',
    (item->>'httpStatus')::integer,(item->>'durationMs')::integer,
    (item->>'titlePresent')::boolean,(item->>'bodyVisible')::boolean,
    (item->>'pageErrors')::integer,(item->>'failedAssets')::integer,
    (item->>'horizontalOverflow')::boolean,NULLIF(item->>'reason','')
  FROM jsonb_array_elements(p_report->'results') AS rows(item);

  UPDATE owner_controls.module_registry
  SET status=CASE WHEN v_failed=0 THEN 'Verified healthy' WHEN v_passed=0 THEN 'Failed' ELSE 'Degraded' END,
    summary=format('Chromium rendered %s of 18 public route/viewport combinations without page errors, failed assets or horizontal overflow. This does not test authenticated workflows or business actions.',v_passed),
    last_checked_at=v_checked_at,updated_at=now()
  WHERE module_key='deep-website-scanner';

  INSERT INTO owner_controls.audit_events(action,source,outcome,details)
  VALUES('browser_scan_ingested','github_actions','accepted',
    jsonb_build_object('runId',v_run_id,'passed',v_passed,'failed',v_failed));

  RETURN jsonb_build_object('runId',v_run_id,'checkedAt',v_checked_at,
    'status',CASE WHEN v_failed=0 THEN 'Verified healthy' WHEN v_passed=0 THEN 'Failed' ELSE 'Degraded' END,
    'resultCount',18,'passedCount',v_passed,'failedCount',v_failed);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_browser_scan_overview()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'run',jsonb_build_object(
        'id',r.id,'checkedAt',r.checked_at,'browser',r.browser,
        'status',CASE WHEN r.checked_at<now()-interval '2 hours' THEN 'Stale'
          WHEN r.status='passed' THEN 'Verified healthy'
          WHEN r.passed_count=0 THEN 'Failed' ELSE 'Degraded' END,
        'passedCount',r.passed_count,'failedCount',r.failed_count,'resultCount',r.result_count
      ),
      'checks',COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'path',c.route,'viewport',c.viewport,'status',c.status,
          'httpStatus',c.http_status,'durationMs',c.duration_ms,
          'titlePresent',c.title_present,'bodyVisible',c.body_visible,
          'pageErrors',c.page_errors,'failedAssets',c.failed_assets,
          'horizontalOverflow',c.horizontal_overflow,'reason',c.reason
        ) ORDER BY c.route,c.viewport)
        FROM owner_controls.browser_scan_checks c WHERE c.run_id=r.id
      ),'[]'::jsonb)
    ) FROM owner_controls.browser_scan_runs r ORDER BY r.checked_at DESC LIMIT 1
  ),jsonb_build_object('run',NULL,'checks','[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.owner_controls_ingest_browser_scan(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_ingest_browser_scan(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_browser_scan_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_browser_scan_overview() TO service_role;
