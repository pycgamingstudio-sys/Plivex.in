-- Private, persisted evidence for GitHub workflows and the active Cloudflare Worker version.
CREATE TABLE IF NOT EXISTS owner_controls.deployment_monitor_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('Verified healthy','Degraded','Failed')),
  main_sha text NOT NULL CHECK (main_sha ~ '^[0-9a-f]{40}$'),
  deploy_workflow_sha text,
  cloudflare_deployment_id text,
  active_version_id text,
  active_version_number integer,
  traffic_percentage numeric NOT NULL CHECK (traffic_percentage BETWEEN 0 AND 100),
  live_http_status integer NOT NULL CHECK (live_http_status BETWEEN 100 AND 599),
  details jsonb NOT NULL CHECK (jsonb_typeof(details)='object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_controls_deployment_runs_checked_idx
  ON owner_controls.deployment_monitor_runs(checked_at DESC);
ALTER TABLE owner_controls.deployment_monitor_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_controls.deployment_monitor_runs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON owner_controls.deployment_monitor_runs TO service_role;

CREATE OR REPLACE FUNCTION public.owner_controls_ingest_deployment_report(p_report jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_checked_at timestamptz;
  v_item jsonb;
  v_names text[]:=ARRAY[]::text[];
  v_expected text[]:=ARRAY[
    'CI','CodeQL Security Analysis','Deploy Plivex to Cloudflare Worker',
    'Owner health scan','Owner browser rendering scan',
    'Owner seven-country tax and currency regression','AGTI official tax source watch'
  ];
  v_healthy integer:=0;
  v_failed integer:=0;
  v_pending integer:=0;
  v_status text;
  v_deploy_sha text;
  v_run_id uuid;
  v_cloudflare jsonb;
  v_live jsonb;
BEGIN
  IF jsonb_typeof(p_report) IS DISTINCT FROM 'object'
    OR p_report->>'scope' IS DISTINCT FROM 'GitHub and Cloudflare deployment center'
    OR p_report->>'mainSha' IS NULL
    OR p_report->>'mainSha' !~ '^[0-9a-f]{40}$'
    OR jsonb_typeof(p_report->'workflowResults') IS DISTINCT FROM 'array'
    OR CASE WHEN jsonb_typeof(p_report->'workflowResults')='array'
      THEN jsonb_array_length(p_report->'workflowResults')<>7 ELSE true END
    OR jsonb_typeof(p_report->'summary') IS DISTINCT FROM 'object'
    OR p_report->>'status' IS NULL THEN
    RAISE EXCEPTION 'Invalid deployment monitor report' USING ERRCODE='22023';
  END IF;
  v_checked_at:=(p_report->>'checkedAt')::timestamptz;
  IF v_checked_at IS NULL OR v_checked_at>now()+interval '5 minutes'
    OR v_checked_at<now()-interval '2 hours' THEN
    RAISE EXCEPTION 'Invalid deployment monitor timestamp' USING ERRCODE='22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_report->'workflowResults')
  LOOP
    IF v_item->>'name' IS NULL
      OR NOT ((v_item->>'name')=ANY(v_expected))
      OR (v_item->>'name')=ANY(v_names)
      OR v_item->>'status' IS NULL
      OR v_item->>'status' NOT IN ('Verified healthy','Degraded','Failed','Stale','Unavailable','Not configured','Untested')
      OR (v_item->>'headSha' IS NOT NULL AND v_item->>'headSha' !~ '^[0-9a-f]{40}$')
      OR (v_item->>'runUrl' IS NOT NULL AND v_item->>'runUrl' NOT LIKE 'https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/%') THEN
      RAISE EXCEPTION 'Invalid deployment workflow evidence' USING ERRCODE='22023';
    END IF;
    v_names:=array_append(v_names,v_item->>'name');
    IF v_item->>'status'='Verified healthy' THEN v_healthy:=v_healthy+1; END IF;
    IF v_item->>'status'='Failed' THEN v_failed:=v_failed+1; END IF;
    IF v_item->>'status' IN ('Stale','Unavailable','Not configured','Untested','Degraded') THEN v_pending:=v_pending+1; END IF;
    IF v_item->>'name'='Deploy Plivex to Cloudflare Worker' THEN v_deploy_sha:=v_item->>'headSha'; END IF;
  END LOOP;
  IF cardinality(v_names)<>7 OR EXISTS(SELECT 1 FROM unnest(v_expected) n WHERE NOT n=ANY(v_names)) THEN
    RAISE EXCEPTION 'Incomplete deployment workflow matrix' USING ERRCODE='22023';
  END IF;

  v_cloudflare:=p_report->'cloudflare';
  v_live:=p_report->'live';
  IF jsonb_typeof(v_cloudflare) IS DISTINCT FROM 'object'
    OR v_cloudflare->>'workerName' IS DISTINCT FROM 'plivex-in'
    OR v_cloudflare->>'status' IS NULL
    OR v_cloudflare->>'status' NOT IN ('Verified healthy','Degraded','Failed','Stale','Not configured')
    OR v_cloudflare->>'trafficPercentage' IS NULL
    OR (v_cloudflare->>'trafficPercentage')::numeric NOT BETWEEN 0 AND 100
    OR v_cloudflare->>'activeVersionCount' IS NULL
    OR (v_cloudflare->>'activeVersionCount')::integer<0
    OR jsonb_typeof(v_live) IS DISTINCT FROM 'object'
    OR v_live->>'status' IS NULL
    OR v_live->>'status' NOT IN ('Verified healthy','Failed')
    OR v_live->>'httpStatus' IS NULL
    OR (v_live->>'httpStatus')::integer NOT BETWEEN 100 AND 599 THEN
    RAISE EXCEPTION 'Invalid Cloudflare or live-site evidence' USING ERRCODE='22023';
  END IF;

  IF (p_report->'summary'->>'workflowsTotal')::integer<>7
    OR (p_report->'summary'->>'healthyWorkflows')::integer<>v_healthy
    OR (p_report->'summary'->>'failedWorkflows')::integer<>v_failed
    OR (p_report->'summary'->>'staleOrPendingWorkflows')::integer<>v_pending
    OR p_report->'summary'->>'mainSha' IS DISTINCT FROM p_report->>'mainSha'
    OR p_report->'summary'->>'deployWorkflowSha' IS DISTINCT FROM v_deploy_sha
    OR (p_report->'summary'->>'cloudflareTrafficPercentage')::numeric IS DISTINCT FROM (v_cloudflare->>'trafficPercentage')::numeric
    OR (p_report->'summary'->>'liveHttpStatus')::integer IS DISTINCT FROM (v_live->>'httpStatus')::integer THEN
    RAISE EXCEPTION 'Deployment monitor summary is inconsistent' USING ERRCODE='22023';
  END IF;

  v_status:=CASE
    WHEN v_failed>0 OR v_cloudflare->>'status'='Failed' OR v_live->>'status'='Failed' THEN 'Failed'
    WHEN v_pending>0 OR v_cloudflare->>'status'<>'Verified healthy'
      OR v_live->>'status'<>'Verified healthy'
      OR (v_cloudflare->>'deploymentAfterRunStarted')::boolean IS DISTINCT FROM true THEN 'Degraded'
    ELSE 'Verified healthy'
  END;
  IF p_report->>'status' IS DISTINCT FROM v_status THEN
    RAISE EXCEPTION 'Deployment monitor status is inconsistent' USING ERRCODE='22023';
  END IF;

  INSERT INTO owner_controls.deployment_monitor_runs(
    checked_at,status,main_sha,deploy_workflow_sha,cloudflare_deployment_id,
    active_version_id,active_version_number,traffic_percentage,live_http_status,details
  ) VALUES (
    v_checked_at,v_status,p_report->>'mainSha',v_deploy_sha,
    v_cloudflare->>'deploymentId',v_cloudflare->>'activeVersionId',
    NULLIF(v_cloudflare->>'activeVersionNumber','')::integer,
    (v_cloudflare->>'trafficPercentage')::numeric,(v_live->>'httpStatus')::integer,p_report
  ) RETURNING id INTO v_run_id;

  UPDATE owner_controls.module_registry
  SET status=v_status,
    summary=format('GitHub workflows: %s healthy, %s failed, %s stale/pending. Cloudflare active version %s at %s%% traffic; live HTTP %s.',
      v_healthy,v_failed,v_pending,COALESCE(v_cloudflare->>'activeVersionNumber','unknown'),
      v_cloudflare->>'trafficPercentage',v_live->>'httpStatus'),
    last_checked_at=v_checked_at,updated_at=now()
  WHERE module_key='github-deployment-center';

  INSERT INTO owner_controls.audit_events(action,source,outcome,details)
  VALUES('deployment_monitor_ingested','github_actions','accepted',
    jsonb_build_object('runId',v_run_id,'status',v_status,'mainSha',p_report->>'mainSha'));

  RETURN jsonb_build_object('runId',v_run_id,'status',v_status,'checkedAt',v_checked_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_deployment_overview()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
  SELECT COALESCE((
    SELECT details || jsonb_build_object(
      'status',CASE WHEN checked_at<now()-interval '45 minutes' THEN 'Stale' ELSE status END,
      'checkedAt',checked_at,'runId',id
    )
    FROM owner_controls.deployment_monitor_runs
    ORDER BY checked_at DESC LIMIT 1
  ),jsonb_build_object('status','Untested','checkedAt',NULL,'workflowResults','[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.owner_controls_ingest_deployment_report(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_ingest_deployment_report(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_deployment_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_deployment_overview() TO service_role;

    OR jsonb_typeof(p_report->'workflowResults') IS DISTINCT FROM 'array'
    OR CASE WHEN jsonb_typeof(p_report->'workflowResults')='array'
      THEN jsonb_array_length(p_report->'workflowResults')<>7 ELSE true END THEN
    RAISE EXCEPTION 'Invalid deployment monitor report' USING ERRCODE='22023';
  END IF;
  v_checked_at:=(p_report->>'checkedAt')::timestamptz;
  IF v_checked_at IS NULL OR v_checked_at>now()+interval '5 minutes'
    OR v_checked_at<now()-interval '2 hours' THEN
    RAISE EXCEPTION 'Invalid deployment monitor timestamp' USING ERRCODE='22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_report->'workflowResults')
  LOOP
    IF NOT ((v_item->>'name')=ANY(v_expected))
      OR (v_item->>'name')=ANY(v_names)
      OR v_item->>'status' NOT IN ('Verified healthy','Degraded','Failed','Stale','Unavailable','Not configured','Untested')
      OR (v_item->>'headSha' IS NOT NULL AND v_item->>'headSha' !~ '^[0-9a-f]{40}$')
      OR (v_item->>'runUrl' IS NOT NULL AND v_item->>'runUrl' NOT LIKE 'https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/%') THEN
      RAISE EXCEPTION 'Invalid deployment workflow evidence' USING ERRCODE='22023';
    END IF;
    v_names:=array_append(v_names,v_item->>'name');
    IF v_item->>'status'='Verified healthy' THEN v_healthy:=v_healthy+1; END IF;
    IF v_item->>'status'='Failed' THEN v_failed:=v_failed+1; END IF;
    IF v_item->>'status' IN ('Stale','Unavailable','Not configured','Untested','Degraded') THEN v_pending:=v_pending+1; END IF;
    IF v_item->>'name'='Deploy Plivex to Cloudflare Worker' THEN v_deploy_sha:=v_item->>'headSha'; END IF;
  END LOOP;
  IF cardinality(v_names)<>7 OR EXISTS(SELECT 1 FROM unnest(v_expected) n WHERE NOT n=ANY(v_names)) THEN
    RAISE EXCEPTION 'Incomplete deployment workflow matrix' USING ERRCODE='22023';
  END IF;

  v_cloudflare:=p_report->'cloudflare';
  v_live:=p_report->'live';
  IF v_cloudflare->>'workerName'<>'plivex-in'
    OR v_cloudflare->>'status' NOT IN ('Verified healthy','Degraded','Failed','Stale','Not configured')
    OR (v_cloudflare->>'trafficPercentage')::numeric NOT BETWEEN 0 AND 100
    OR (v_cloudflare->>'activeVersionCount')::integer<0
    OR v_live->>'status' NOT IN ('Verified healthy','Failed')
    OR (v_live->>'httpStatus')::integer NOT BETWEEN 100 AND 599 THEN
    RAISE EXCEPTION 'Invalid Cloudflare or live-site evidence' USING ERRCODE='22023';
  END IF;

  IF (p_report->'summary'->>'workflowsTotal')::integer<>7
    OR (p_report->'summary'->>'healthyWorkflows')::integer<>v_healthy
    OR (p_report->'summary'->>'failedWorkflows')::integer<>v_failed
    OR (p_report->'summary'->>'staleOrPendingWorkflows')::integer<>v_pending
    OR p_report->'summary'->>'mainSha' IS DISTINCT FROM p_report->>'mainSha'
    OR p_report->'summary'->>'deployWorkflowSha' IS DISTINCT FROM v_deploy_sha
    OR (p_report->'summary'->>'cloudflareTrafficPercentage')::numeric IS DISTINCT FROM (v_cloudflare->>'trafficPercentage')::numeric
    OR (p_report->'summary'->>'liveHttpStatus')::integer IS DISTINCT FROM (v_live->>'httpStatus')::integer THEN
    RAISE EXCEPTION 'Deployment monitor summary is inconsistent' USING ERRCODE='22023';
  END IF;

  v_status:=CASE
    WHEN v_failed>0 OR v_cloudflare->>'status'='Failed' OR v_live->>'status'='Failed' THEN 'Failed'
    WHEN v_pending>0 OR v_cloudflare->>'status'<>'Verified healthy'
      OR v_live->>'status'<>'Verified healthy'
      OR (v_cloudflare->>'deploymentAfterRunStarted')::boolean IS DISTINCT FROM true THEN 'Degraded'
    ELSE 'Verified healthy'
  END;
  IF p_report->>'status' IS DISTINCT FROM v_status THEN
    RAISE EXCEPTION 'Deployment monitor status is inconsistent' USING ERRCODE='22023';
  END IF;

  INSERT INTO owner_controls.deployment_monitor_runs(
    checked_at,status,main_sha,deploy_workflow_sha,cloudflare_deployment_id,
    active_version_id,active_version_number,traffic_percentage,live_http_status,details
  ) VALUES (
    v_checked_at,v_status,p_report->>'mainSha',v_deploy_sha,
    v_cloudflare->>'deploymentId',v_cloudflare->>'activeVersionId',
    NULLIF(v_cloudflare->>'activeVersionNumber','')::integer,
    (v_cloudflare->>'trafficPercentage')::numeric,(v_live->>'httpStatus')::integer,p_report
  ) RETURNING id INTO v_run_id;

  UPDATE owner_controls.module_registry
  SET status=v_status,
    summary=format('GitHub workflows: %s healthy, %s failed, %s stale/pending. Cloudflare active version %s at %s%% traffic; live HTTP %s.',
      v_healthy,v_failed,v_pending,COALESCE(v_cloudflare->>'activeVersionNumber','unknown'),
      v_cloudflare->>'trafficPercentage',v_live->>'httpStatus'),
    last_checked_at=v_checked_at,updated_at=now()
  WHERE module_key='github-deployment-center';

  INSERT INTO owner_controls.audit_events(action,source,outcome,details)
  VALUES('deployment_monitor_ingested','github_actions','accepted',
    jsonb_build_object('runId',v_run_id,'status',v_status,'mainSha',p_report->>'mainSha'));

  RETURN jsonb_build_object('runId',v_run_id,'status',v_status,'checkedAt',v_checked_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_deployment_overview()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
  SELECT COALESCE((
    SELECT details || jsonb_build_object(
      'status',CASE WHEN checked_at<now()-interval '45 minutes' THEN 'Stale' ELSE status END,
      'checkedAt',checked_at,'runId',id
    )
    FROM owner_controls.deployment_monitor_runs
    ORDER BY checked_at DESC LIMIT 1
  ),jsonb_build_object('status','Untested','checkedAt',NULL,'workflowResults','[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.owner_controls_ingest_deployment_report(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_ingest_deployment_report(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_deployment_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_deployment_overview() TO service_role;
