-- Persistent evidence for the deterministic seven-country tax/currency regression matrix.
CREATE TABLE IF NOT EXISTS owner_controls.country_operation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_at timestamptz NOT NULL,
  registry_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('Verified healthy','Degraded','Failed')),
  result_count integer NOT NULL CHECK (result_count=101),
  passed_count integer NOT NULL CHECK (passed_count BETWEEN 0 AND 101),
  failed_count integer NOT NULL CHECK (failed_count BETWEEN 0 AND 101),
  restricted_count integer NOT NULL CHECK (restricted_count BETWEEN 0 AND 101),
  limitation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (passed_count+failed_count=result_count)
);
CREATE TABLE IF NOT EXISTS owner_controls.country_operation_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES owner_controls.country_operation_runs(id) ON DELETE CASCADE,
  check_key text NOT NULL,
  country_code text NOT NULL CHECK (country_code IN ('GLOBAL','IN','US','GB','AE','CA','AU','SG')),
  status text NOT NULL CHECK (status IN ('passed','failed')),
  classification text NOT NULL CHECK (classification IN ('verified','restricted')),
  expected text NOT NULL,
  actual text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(run_id,country_code,check_key)
);
CREATE INDEX IF NOT EXISTS owner_controls_country_runs_checked_idx
  ON owner_controls.country_operation_runs(checked_at DESC);
CREATE INDEX IF NOT EXISTS owner_controls_country_checks_run_idx
  ON owner_controls.country_operation_checks(run_id);
ALTER TABLE owner_controls.country_operation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_controls.country_operation_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_controls.country_operation_runs FROM PUBLIC,anon,authenticated;
REVOKE ALL ON owner_controls.country_operation_checks FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON owner_controls.country_operation_runs TO service_role;
GRANT SELECT,INSERT ON owner_controls.country_operation_checks TO service_role;

CREATE OR REPLACE FUNCTION public.owner_controls_ingest_country_operations(p_report jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_checked_at timestamptz;
  v_run_id uuid;
  v_item jsonb;
  v_check_key text;
  v_country text;
  v_status text;
  v_classification text;
  v_expected text;
  v_actual text;
  v_seen text[] := ARRAY[]::text[];
  v_passed integer:=0;
  v_failed integer:=0;
  v_restricted integer:=0;
  v_key text;
  v_report_status text;
  v_expected_keys text[]:=ARRAY[
    'country_registry_exact_set','workspace_currency','invoice_currency','tax_profile_currency','capability_currency',
    'standard_rate_rule_available','standard_rate_currency','standard_rate_bps',
    'india_legacy_adapter_guard','us_jurisdiction_guard','canada_province_guard',
    'us_issuance_guard','canada_issuance_guard','us_tax_calculation_guard','canada_tax_calculation_guard',
    'unknown_currency_rejected'
  ];
BEGIN
  IF jsonb_typeof(p_report) IS DISTINCT FROM 'object'
    OR p_report->>'scope' IS DISTINCT FROM 'seven-country tax and currency regression'
    OR jsonb_typeof(p_report->'results') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_report->'results')<>101 THEN
    RAISE EXCEPTION 'Invalid country operations report' USING ERRCODE='22023';
  END IF;
  v_checked_at:=(p_report->>'checkedAt')::timestamptz;
  IF v_checked_at IS NULL OR v_checked_at>now()+interval '5 minutes'
    OR v_checked_at<now()-interval '7 days' THEN
    RAISE EXCEPTION 'Invalid country operations timestamp' USING ERRCODE='22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_report->'results')
  LOOP
    v_check_key:=v_item->>'checkKey';
    v_country:=v_item->>'country';
    v_status:=v_item->>'status';
    v_classification:=v_item->>'classification';
    v_expected:=v_item->>'expected';
    v_actual:=v_item->>'actual';
    v_key:=v_country||':'||v_check_key;
    IF v_country NOT IN ('GLOBAL','IN','US','GB','AE','CA','AU','SG')
      OR v_check_key IS NULL OR length(v_check_key)>100
      OR NOT (v_check_key=ANY(v_expected_keys)
        OR v_check_key ~ '^canadian_province_(rule_available|currency|identity|components)_(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)$')
      OR v_status NOT IN ('passed','failed')
      OR v_classification NOT IN ('verified','restricted')
      OR v_expected IS NULL OR length(v_expected)>256
      OR v_actual IS NULL OR length(v_actual)>256
      OR v_key=ANY(v_seen)
      OR (v_status='passed' AND v_expected<>v_actual)
      OR (v_status='failed' AND v_expected=v_actual)
      OR (v_classification='restricted' AND v_check_key NOT LIKE '%guard%' AND v_check_key NOT LIKE '%issuance%') THEN
      RAISE EXCEPTION 'Invalid country operations check' USING ERRCODE='22023';
    END IF;
    v_seen:=array_append(v_seen,v_key);
    IF v_status='passed' THEN v_passed:=v_passed+1; ELSE v_failed:=v_failed+1; END IF;
    IF v_classification='restricted' THEN v_restricted:=v_restricted+1; END IF;
  END LOOP;

  IF cardinality(v_seen)<>101 THEN RAISE EXCEPTION 'Incomplete country operations matrix' USING ERRCODE='22023'; END IF;
  IF (p_report->'summary'->>'totalChecks')::integer<>101
    OR (p_report->'summary'->>'passedChecks')::integer<>v_passed
    OR (p_report->'summary'->>'failedChecks')::integer<>v_failed
    OR (p_report->'summary'->>'restrictedChecks')::integer<>v_restricted
    OR (p_report->'summary'->>'currenciesVerified')::integer<>7
    OR (p_report->'summary'->>'canadianProvincesVerified')::integer<>13 THEN
    RAISE EXCEPTION 'Country operations summary does not match checks' USING ERRCODE='22023';
  END IF;
  v_report_status:=CASE WHEN v_failed>0 THEN 'Failed' WHEN v_restricted>0 THEN 'Degraded' ELSE 'Verified healthy' END;
  IF p_report->>'status' IS DISTINCT FROM v_report_status THEN
    RAISE EXCEPTION 'Country operations status is inconsistent' USING ERRCODE='22023';
  END IF;

  INSERT INTO owner_controls.country_operation_runs(
    checked_at,registry_version,status,result_count,passed_count,failed_count,restricted_count,limitation
  ) VALUES(
    v_checked_at,p_report->>'registryVersion',v_report_status,101,v_passed,v_failed,v_restricted,
    COALESCE(p_report->>'limitation','Tax regression evidence is not legal approval.')
  ) RETURNING id INTO v_run_id;

  INSERT INTO owner_controls.country_operation_checks(run_id,check_key,country_code,status,classification,expected,actual)
  SELECT v_run_id,item->>'checkKey',item->>'country',item->>'status',
    item->>'classification',item->>'expected',item->>'actual'
  FROM jsonb_array_elements(p_report->'results') AS rows(item);

  UPDATE owner_controls.module_registry
  SET status=v_report_status,
    summary=format('Seven-country deterministic tax/currency regression: %s/101 checks passed, %s restricted capability checks. US/Canada/India issuance gaps remain intentionally gated pending jurisdiction/legal completion.',
      v_passed,v_restricted),
    last_checked_at=v_checked_at,updated_at=now()
  WHERE module_key='global-country-operations';

  INSERT INTO owner_controls.audit_events(action,source,outcome,details)
  VALUES('country_operations_ingested','github_actions','accepted',
    jsonb_build_object('runId',v_run_id,'status',v_report_status,'passed',v_passed,'failed',v_failed,'restricted',v_restricted));

  RETURN jsonb_build_object('runId',v_run_id,'status',v_report_status,
    'resultCount',101,'passedCount',v_passed,'failedCount',v_failed,'restrictedCount',v_restricted,
    'checkedAt',v_checked_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_country_operations_overview()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'run',jsonb_build_object(
        'id',r.id,'checkedAt',r.checked_at,'registryVersion',r.registry_version,
        'status',CASE WHEN r.checked_at<now()-interval '26 hours' THEN 'Stale' ELSE r.status END,
        'resultCount',r.result_count,'passedCount',r.passed_count,
        'failedCount',r.failed_count,'restrictedCount',r.restricted_count,
        'limitation',r.limitation
      ),
      'checks',COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'checkKey',c.check_key,'country',c.country_code,'status',c.status,
          'classification',c.classification,'expected',c.expected,'actual',c.actual
        ) ORDER BY c.country_code,c.check_key)
        FROM owner_controls.country_operation_checks c WHERE c.run_id=r.id
      ),'[]'::jsonb)
    ) FROM owner_controls.country_operation_runs r ORDER BY r.checked_at DESC LIMIT 1
  ),jsonb_build_object('run',NULL,'checks','[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.owner_controls_ingest_country_operations(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_ingest_country_operations(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_country_operations_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_country_operations_overview() TO service_role;
