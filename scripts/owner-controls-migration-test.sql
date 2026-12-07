-- Ephemeral PostgreSQL integration test for the additive Controls evidence migration.
-- This file is executed only by GitHub Actions against a disposable postgres:16 service.

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE SCHEMA global;

CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text NOT NULL);
INSERT INTO supabase_migrations.schema_migrations(version) VALUES ('20261207150000');

DO $diagnostic_fixture_tables$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'public.invoices','public.invoice_items','public.clients','public.quotations',
    'public.subscriptions','public.workspace_members','public.workspace_settings','public.payment_logs',
    'global.invoices','global.invoice_items','global.clients','global.workspaces'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    EXECUTE format('CREATE TABLE %s (id uuid PRIMARY KEY)',v_table);
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',v_table);
  END LOOP;
END;
$diagnostic_fixture_tables$;


\i supabase/migrations/20261205072444_owner_controls_evidence_store.sql
\i supabase/migrations/20261206160000_agti_official_source_watch.sql
\i supabase/migrations/20261206180000_agti_owner_overview.sql
\i supabase/migrations/20261206190000_owner_controls_module_registry_agti_review.sql
\i supabase/migrations/20261206200000_agti_cbic_gst_watch_url.sql
\i supabase/migrations/20261207150000_owner_controls_api_diagnostics.sql
\i supabase/migrations/20261207160000_owner_controls_security_diagnostics.sql
\i supabase/migrations/20261207142850_owner_controls_scheduled_diagnostics.sql
\i supabase/migrations/20261207144749_owner_controls_scheduled_diagnostics.sql
\i supabase/migrations/20261207190000_owner_controls_customer_overview.sql
\i supabase/migrations/20261207200000_owner_controls_scheduled_diagnostics_forward.sql
\i supabase/migrations/20261207210000_agti_source_change_analysis.sql

DO $$
DECLARE
  v_rls_count integer;
BEGIN
  IF has_schema_privilege('anon', 'owner_controls', 'USAGE') THEN
    RAISE EXCEPTION 'anon unexpectedly has owner_controls schema usage';
  END IF;
  IF has_schema_privilege('authenticated', 'owner_controls', 'USAGE') THEN
    RAISE EXCEPTION 'authenticated unexpectedly has owner_controls schema usage';
  END IF;
  IF has_table_privilege('anon', 'owner_controls.scan_runs', 'SELECT')
     OR has_table_privilege('authenticated', 'owner_controls.scan_runs', 'SELECT')
     OR has_table_privilege('service_role', 'owner_controls.scan_runs', 'SELECT') THEN
    RAISE EXCEPTION 'direct table access unexpectedly granted';
  END IF;
  IF has_function_privilege('anon', 'public.owner_controls_overview()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.owner_controls_overview()', 'EXECUTE') THEN
    RAISE EXCEPTION 'untrusted role can execute private overview RPC';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.owner_controls_overview()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.owner_controls_ingest_public_scan(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role is missing required RPC execution';
  END IF;

  SELECT count(*) INTO v_rls_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'owner_controls'
    AND c.relname IN ('scan_runs', 'scan_checks', 'incidents', 'audit_events')
    AND c.relrowsecurity;
  IF v_rls_count <> 4 THEN
    RAISE EXCEPTION 'RLS is not enabled on all Controls evidence tables';
  END IF;
END;
$$;

SET ROLE service_role;
DO $$
DECLARE
  v_paths text[] := ARRAY[
    '/', '/pricing', '/features', '/about', '/login', '/register',
    '/privacy-policy', '/terms-of-service', '/contact-us'
  ];
  v_results jsonb;
  v_report jsonb;
  v_run_id uuid;
  v_overview jsonb;
  v_index integer;
BEGIN
  SELECT jsonb_agg(
    jsonb_build_object(
      'path', p.path,
      'status', CASE WHEN p.path = '/' THEN 'failed' ELSE 'passed' END,
      'httpStatus', CASE WHEN p.path = '/' THEN 503 ELSE 200 END,
      'durationMs', 12,
      'reason', CASE WHEN p.path = '/' THEN 'network_or_timeout' ELSE NULL END
    ) ORDER BY p.ordinality
  )
  INTO v_results
  FROM unnest(v_paths) WITH ORDINALITY AS p(path, ordinality);

  v_report := jsonb_build_object(
    'checkedAt', now() - interval '1 second',
    'scope', 'public HTTP availability only',
    'results', v_results
  );
  v_run_id := public.owner_controls_ingest_public_scan(v_report);
  IF v_run_id IS NULL THEN RAISE EXCEPTION 'ingest did not return a run ID'; END IF;

  v_overview := public.owner_controls_overview();
  IF (v_overview->>'openIncidents')::integer <> 1 THEN
    RAISE EXCEPTION 'failed route did not create exactly one incident';
  END IF;
  IF v_overview->'moduleStatuses'->>'Live System Health' <> 'Failed' THEN
    RAISE EXCEPTION 'failed route did not mark live system health as failed';
  END IF;
  IF jsonb_array_length(v_overview->'recentChecks') <> 9 THEN
    RAISE EXCEPTION 'overview did not return all nine route checks';
  END IF;

  SELECT jsonb_agg(
    jsonb_build_object(
      'path', p.path, 'status', 'passed', 'httpStatus', 200, 'durationMs', 10
    ) ORDER BY p.ordinality
  )
  INTO v_results
  FROM unnest(v_paths) WITH ORDINALITY AS p(path, ordinality);

  v_report := jsonb_build_object(
    'checkedAt', now(),
    'scope', 'public HTTP availability only',
    'results', v_results
  );
  PERFORM public.owner_controls_ingest_public_scan(v_report);
  v_overview := public.owner_controls_overview();

  IF (v_overview->>'openIncidents')::integer <> 0 THEN
    RAISE EXCEPTION 'passing route check did not resolve its active incident';
  END IF;
  IF v_overview->'moduleStatuses'->>'Live System Health' <> 'Verified healthy' THEN
    RAISE EXCEPTION 'passing route checks did not restore verified healthy status';
  END IF;

  BEGIN
    PERFORM public.owner_controls_ingest_public_scan(
      jsonb_build_object('checkedAt', now(), 'scope', 'public HTTP availability only', 'results', '[]'::jsonb)
    );
    RAISE EXCEPTION 'invalid empty report unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;
END;
$$;
RESET ROLE;

DO $$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM global.tax_source_watchlist;
  IF v_count <> 14 THEN RAISE EXCEPTION 'AGTI source registry seed expected 14 rows, found %', v_count; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='global.tax_source_watchlist'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='global.tax_source_observations'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='global.tax_change_candidates'::regclass) THEN
    RAISE EXCEPTION 'RLS must be enabled on all AGTI evidence tables';
  END IF;
  IF has_table_privilege('anon','global.tax_source_watchlist','SELECT')
     OR has_table_privilege('authenticated','global.tax_source_watchlist','SELECT')
     OR has_table_privilege('anon','global.tax_change_candidates','SELECT')
     OR has_table_privilege('authenticated','global.tax_change_candidates','SELECT') THEN
    RAISE EXCEPTION 'untrusted role has direct access to AGTI evidence tables';
  END IF;
  IF has_function_privilege('anon','public.agti_list_active_tax_sources()','EXECUTE')
     OR has_function_privilege('authenticated','public.agti_list_active_tax_sources()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.agti_list_active_tax_sources()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.agti_record_tax_source_observation(text,timestamp with time zone,integer,text,text,text,text,jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.agti_get_source_watch_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.agti_get_source_watch_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'AGTI RPC grants are not least-privilege';
  END IF;
END;
$$;

SET ROLE service_role;
DO $$
DECLARE v_first jsonb; v_second jsonb; v_candidates integer;
BEGIN
  v_first := public.agti_record_tax_source_observation(
    'IN-CBIC-TAX-INFO',now(),200,repeat('a',64),NULL,NULL,NULL,'{"collector":"migration-test"}'::jsonb
  );
  IF v_first->>'status' <> 'unchanged' THEN RAISE EXCEPTION 'first source observation should establish baseline'; END IF;
  v_second := public.agti_record_tax_source_observation(
    'IN-CBIC-TAX-INFO',now(),200,repeat('b',64),NULL,NULL,NULL,
    '{"collector":"migration-test","sourceExcerpt":"GST rate notice effective 2026-04-01 at 18%","documentTitle":"GST notification","preliminaryAnalysis":{"candidateType":"possible_rate_reference","possibleRates":["18%"],"possibleDates":["2026-04-01"]}}'::jsonb
  );
  PERFORM public.agti_record_tax_source_observation(
    'IN-CBIC-TAX-INFO',now(),200,repeat('b',64),NULL,NULL,NULL,
    '{"collector":"migration-test","sourceExcerpt":"GST rate notice refreshed excerpt at 18%","documentTitle":"GST notification refreshed","preliminaryAnalysis":{"candidateType":"possible_rate_reference","possibleRates":["18%"],"possibleDates":["2026-04-01"]}}'::jsonb
  );
  IF v_second->>'status' <> 'changed' OR v_second->>'candidateId' IS NULL THEN
    RAISE EXCEPTION 'changed source hash did not create a review candidate';
  END IF;
  SELECT count(*) INTO v_candidates FROM global.tax_change_candidates WHERE source_key='IN-CBIC-TAX-INFO' AND status='pending_review';
  IF v_candidates <> 1 THEN RAISE EXCEPTION 'expected exactly one pending AGTI review candidate'; END IF;
  IF public.agti_get_source_watch_overview()->>'sourceCount' <> '14'
     OR public.agti_get_source_watch_overview()->>'pendingReviewCount' <> '1' THEN
    RAISE EXCEPTION 'AGTI owner overview did not report the seeded sources and pending candidate';
  END IF;
END;
$$;
RESET ROLE;

INSERT INTO auth.users(id) VALUES ('00000000-0000-4000-8000-000000000001');

DO $module_registry_check$
DECLARE
  v_module_count integer;
BEGIN
  SELECT count(*) INTO v_module_count FROM owner_controls.module_registry;
  IF v_module_count <> 21 THEN
    RAISE EXCEPTION 'expected 21 owner modules, found %', v_module_count;
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.module_registry'::regclass) THEN
    RAISE EXCEPTION 'module registry RLS is not enabled';
  END IF;
  IF has_table_privilege('anon','owner_controls.module_registry','SELECT')
     OR has_table_privilege('authenticated','owner_controls.module_registry','SELECT')
     OR NOT has_table_privilege('service_role','owner_controls.module_registry','SELECT') THEN
    RAISE EXCEPTION 'module registry table grants are not least-privilege';
  END IF;
  IF has_function_privilege('anon','public.owner_controls_modules_overview()','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_modules_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_modules_overview()','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_agti_review_queue()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_agti_review_queue()','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_agti_nova_context()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_agti_nova_context()','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_review_agti_candidate(uuid,text,text,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_review_agti_candidate(uuid,text,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'owner module or AGTI review RPC grants are not least-privilege';
  END IF;
END;
$module_registry_check$;

SET ROLE service_role;
DO $agti_review_check$
DECLARE
  v_queue jsonb;
  v_candidate_id uuid;
  v_review jsonb;
BEGIN
  v_queue := public.owner_controls_agti_review_queue();
  IF jsonb_array_length(v_queue->'sources') <> 14
     OR jsonb_array_length(v_queue->'candidates') <> 1
     OR COALESCE(v_queue->'candidates'->0->>'sourceExcerpt','') NOT LIKE 'GST rate notice refreshed%'
     OR COALESCE(v_queue->'candidates'->0->'preliminaryAnalysis'->>'candidateType','') <> 'possible_rate_reference' THEN
    RAISE EXCEPTION 'AGTI owner review queue did not return expected sources and pending candidate';
  END IF;
  SELECT (value->>'id')::uuid INTO v_candidate_id
  FROM jsonb_array_elements(v_queue->'candidates') LIMIT 1;
  v_review := public.owner_controls_review_agti_candidate(
    v_candidate_id,
    'approved_for_analysis',
    'Acknowledged for legal/tax analysis only. This does not approve or publish a tax rule.',
    '00000000-0000-4000-8000-000000000001'
  );
  IF v_review->>'status' <> 'approved_for_analysis' THEN
    RAISE EXCEPTION 'AGTI candidate was not marked for analysis';
  END IF;
  IF jsonb_array_length(public.owner_controls_agti_nova_context()->'candidates') <> 1
     OR public.owner_controls_agti_nova_context()->'candidates'->0->>'status' <> 'approved_for_analysis' THEN
    RAISE EXCEPTION 'Nova owner context did not include the approved AGTI analysis candidate';
  END IF;
  IF EXISTS (SELECT 1 FROM global.tax_change_candidates WHERE id=v_candidate_id AND status='pending_review') THEN
    RAISE EXCEPTION 'reviewed AGTI candidate remains pending';
  END IF;
END;
$agti_review_check$;
RESET ROLE;

DO $agti_audit_check$
DECLARE
  v_review_count integer;
BEGIN
  SELECT count(*) INTO v_review_count
  FROM owner_controls.audit_events
  WHERE action='agti_candidate_reviewed'
    AND actor_user_id='00000000-0000-4000-8000-000000000001';
  IF v_review_count <> 1 THEN
    RAISE EXCEPTION 'AGTI review action was not audited';
  END IF;
END;
$agti_audit_check$;

DO $agti_cbic_source_check$
DECLARE
  v_source_url text;
BEGIN
  SELECT source_url INTO v_source_url
  FROM global.tax_source_watchlist
  WHERE source_key='IN-CBIC-TAX-INFO';
  IF v_source_url <> 'https://cbic-gst.gov.in/' THEN
    RAISE EXCEPTION 'CBIC watch URL did not move to the official GST portal';
  END IF;
END;
$agti_cbic_source_check$;

SELECT 'owner-controls and AGTI migration integration tests passed' AS result;


DO $api_diagnostics_permissions$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.api_diagnostic_runs'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.api_diagnostic_checks'::regclass) THEN
    RAISE EXCEPTION 'API diagnostic evidence tables must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','owner_controls.api_diagnostic_runs','SELECT')
     OR has_table_privilege('authenticated','owner_controls.api_diagnostic_runs','SELECT')
     OR has_table_privilege('anon','owner_controls.api_diagnostic_checks','SELECT')
     OR has_table_privilege('authenticated','owner_controls.api_diagnostic_checks','SELECT') THEN
    RAISE EXCEPTION 'browser roles must not read API diagnostic evidence tables directly';
  END IF;
  IF has_function_privilege('anon','public.owner_controls_record_api_diagnostics(timestamp with time zone,jsonb,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_record_api_diagnostics(timestamp with time zone,jsonb,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_record_api_diagnostics(timestamp with time zone,jsonb,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_api_diagnostics_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_api_diagnostics_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'API diagnostic RPC grants are not least-privilege';
  END IF;
END;
$api_diagnostics_permissions$;

SET ROLE service_role;
DO $api_diagnostics_behavior$
DECLARE
  v_results jsonb := jsonb_build_array(
    jsonb_build_object('functionName','save-invoice','status','passed','httpStatus',401,'durationMs',10,'responseClass','gateway_auth_rejection'),
    jsonb_build_object('functionName','global-invoices','status','passed','httpStatus',401,'durationMs',11,'responseClass','gateway_auth_rejection'),
    jsonb_build_object('functionName','global-quotations','status','passed','httpStatus',401,'durationMs',12,'responseClass','gateway_auth_rejection'),
    jsonb_build_object('functionName','workspace-records','status','passed','httpStatus',403,'durationMs',13,'responseClass','handler_auth_rejection'),
    jsonb_build_object('functionName','assistant-chat','status','passed','httpStatus',401,'durationMs',14,'responseClass','gateway_auth_rejection'),
    jsonb_build_object('functionName','owner-controls','status','failed','httpStatus',200,'durationMs',15,'responseClass','unexpected_response')
  );
  v_saved jsonb;
  v_overview jsonb;
BEGIN
  v_saved := public.owner_controls_record_api_diagnostics(now(),v_results,'00000000-0000-4000-8000-000000000001');
  IF v_saved->>'status' <> 'Failed'
     OR v_saved->>'passedCount' <> '5'
     OR v_saved->>'failedCount' <> '1' THEN
    RAISE EXCEPTION 'API diagnostics did not preserve mixed pass/fail results';
  END IF;
  v_overview := public.owner_controls_api_diagnostics_overview();
  IF v_overview->'run'->>'status' <> 'Failed'
     OR jsonb_array_length(v_overview->'checks') <> 6 THEN
    RAISE EXCEPTION 'API diagnostics overview did not return the persisted six checks';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='api-diagnostics') <> 'Failed' THEN
    RAISE EXCEPTION 'API Diagnostics module did not reflect failed evidence';
  END IF;
  BEGIN
    PERFORM public.owner_controls_record_api_diagnostics(now(),'[]'::jsonb,'00000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'incomplete API diagnostic set unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;
END;
$api_diagnostics_behavior$;
RESET ROLE;


DO $database_diagnostics_permissions$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.database_diagnostic_runs'::regclass) THEN
    RAISE EXCEPTION 'Database diagnostic evidence table must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','owner_controls.database_diagnostic_runs','SELECT')
     OR has_table_privilege('authenticated','owner_controls.database_diagnostic_runs','SELECT')
     OR has_function_privilege('anon','public.owner_controls_run_database_diagnostics(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_run_database_diagnostics(uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_run_database_diagnostics(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_database_diagnostics_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_database_diagnostics_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Database diagnostic grants are not least-privilege';
  END IF;
END;
$database_diagnostics_permissions$;

SET ROLE service_role;
DO $database_diagnostics_behavior$
DECLARE
  v_report jsonb;
  v_overview jsonb;
BEGIN
  v_report := public.owner_controls_run_database_diagnostics('00000000-0000-4000-8000-000000000001');
  IF v_report->>'status' <> 'Verified healthy' THEN
    RAISE EXCEPTION 'Expected disposable database diagnostic fixture to be healthy: %',v_report;
  END IF;
  IF v_report->'tenantTableRls'->>'verifiedTables' <> '12'
     OR v_report->'tenantTableRls'->>'allEnabled' <> 'true' THEN
    RAISE EXCEPTION 'Database diagnostics did not verify all twelve RLS fixtures';
  END IF;
  v_overview := public.owner_controls_database_diagnostics_overview();
  IF v_overview->>'status' <> 'Verified healthy'
     OR jsonb_array_length(v_overview->'checks') <> 4 THEN
    RAISE EXCEPTION 'Database diagnostics overview did not return the persisted evidence';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='database-inspector') <> 'Verified healthy' THEN
    RAISE EXCEPTION 'Database Inspector module did not reflect actual diagnostic evidence';
  END IF;
END;

$database_diagnostics_behavior$;
RESET ROLE;

DO $database_diagnostics_audit_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM owner_controls.audit_events
    WHERE actor_user_id='00000000-0000-4000-8000-000000000001'
      AND action='api_diagnostics_recorded'
  ) OR NOT EXISTS (
    SELECT 1 FROM owner_controls.audit_events
    WHERE actor_user_id='00000000-0000-4000-8000-000000000001'
      AND action='database_diagnostics_recorded'
  ) THEN
    RAISE EXCEPTION 'diagnostic audit events are missing the verified owner actor';
  END IF;
END;
$database_diagnostics_audit_check$;


DO $security_diagnostics_permissions$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.security_diagnostic_runs'::regclass) THEN
    RAISE EXCEPTION 'Security diagnostic evidence table must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','owner_controls.security_diagnostic_runs','SELECT')
     OR has_table_privilege('authenticated','owner_controls.security_diagnostic_runs','SELECT')
     OR has_function_privilege('anon','public.owner_controls_run_security_diagnostics(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_run_security_diagnostics(uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_run_security_diagnostics(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_security_diagnostics_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_security_diagnostics_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Security diagnostic grants are not least-privilege';
  END IF;
END;
$security_diagnostics_permissions$;

SET ROLE service_role;
DO $security_diagnostics_behavior$
DECLARE
  v_report jsonb;
  v_overview jsonb;
  v_status text;
BEGIN
  v_report := public.owner_controls_run_security_diagnostics('00000000-0000-4000-8000-000000000001');
  v_status := v_report->>'status';
  IF v_status NOT IN ('Verified healthy','Degraded','Failed') THEN
    RAISE EXCEPTION 'Security diagnostic status is invalid: %',v_report;
  END IF;
  IF jsonb_typeof(v_report->'exposedTablesWithoutRls') <> 'array'
     OR jsonb_typeof(v_report->'exposedSecurityDefinerFunctions') <> 'array' THEN
    RAISE EXCEPTION 'Security diagnostics did not return structured findings';
  END IF;
  v_overview := public.owner_controls_security_diagnostics_overview();
  IF v_overview->>'status' <> v_status
     OR v_overview->'summary' IS NULL THEN
    RAISE EXCEPTION 'Security diagnostics overview did not return persisted evidence';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='security-operations-center') <> v_status THEN
    RAISE EXCEPTION 'Security Operations module did not reflect actual diagnostic findings';
  END IF;
END;
$security_diagnostics_behavior$;
RESET ROLE;

DO $security_diagnostics_audit$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM owner_controls.audit_events
    WHERE actor_user_id='00000000-0000-4000-8000-000000000001'
      AND action='security_diagnostics_recorded'
  ) THEN
    RAISE EXCEPTION 'Security diagnostic action was not attributed to the verified owner';
  END IF;
END;
$security_diagnostics_audit$;

\i supabase/migrations/20261207100000_owner_controls_browser_evidence.sql

DO $browser_diagnostics_permissions$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.browser_scan_runs'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.browser_scan_checks'::regclass) THEN
    RAISE EXCEPTION 'Browser evidence tables must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','owner_controls.browser_scan_runs','SELECT')
     OR has_table_privilege('authenticated','owner_controls.browser_scan_runs','SELECT')
     OR has_table_privilege('anon','owner_controls.browser_scan_checks','SELECT')
     OR has_table_privilege('authenticated','owner_controls.browser_scan_checks','SELECT')
     OR has_function_privilege('anon','public.owner_controls_ingest_browser_scan(jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_ingest_browser_scan(jsonb)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_ingest_browser_scan(jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_browser_scan_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_browser_scan_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Browser evidence grants are not least-privilege';
  END IF;
END;
$browser_diagnostics_permissions$;

SET ROLE service_role;
DO $browser_diagnostics_behavior$
DECLARE
  v_report jsonb;
  v_item jsonb;
  v_result jsonb;
  v_overview jsonb;
  v_routes text[] := ARRAY['/','/pricing','/features','/about','/login','/register','/privacy-policy','/terms-of-service','/contact-us'];
  v_path text;
  v_viewport text;
BEGIN
  v_report := jsonb_build_object(
    'checkedAt',now(),
    'scope','public browser rendering and asset checks',
    'browser','chromium',
    'results','[]'::jsonb
  );
  FOREACH v_viewport IN ARRAY ARRAY['desktop','mobile'] LOOP
    FOREACH v_path IN ARRAY v_routes LOOP
      v_item := jsonb_build_object(
        'path',v_path,'viewport',v_viewport,'status','passed',
        'httpStatus',200,'durationMs',25,'titlePresent',true,'bodyVisible',true,
        'pageErrors',0,'failedAssets',0,'horizontalOverflow',false,'reason',NULL
      );
      v_report := jsonb_set(v_report,'{results}',(v_report->'results') || jsonb_build_array(v_item));
    END LOOP;
  END LOOP;
  v_result := public.owner_controls_ingest_browser_scan(v_report);
  IF v_result->>'status'<>'Verified healthy'
    OR v_result->>'passedCount'<>'18'
    OR v_result->>'failedCount'<>'0' THEN
    RAISE EXCEPTION 'Browser evidence ingestion did not persist the complete passing fixture: %',v_result;
  END IF;
  v_overview := public.owner_controls_browser_scan_overview();
  IF v_overview->'run'->>'status'<>'Verified healthy'
    OR jsonb_array_length(v_overview->'checks')<>18 THEN
    RAISE EXCEPTION 'Browser evidence overview did not return all 18 checks';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='deep-website-scanner')<>'Verified healthy' THEN
    RAISE EXCEPTION 'Deep Website Scanner module did not reflect persisted evidence';
  END IF;
  v_report := jsonb_set(v_report,'{results,0,status}','"failed"'::jsonb);
  BEGIN
    PERFORM public.owner_controls_ingest_browser_scan(v_report);
    RAISE EXCEPTION 'Inconsistent browser status unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
END;
$browser_diagnostics_behavior$;
RESET ROLE;

SELECT 'owner browser evidence migration tests passed' AS result;
\i supabase/migrations/20261207110000_owner_controls_incident_notification_audit.sql

DO $incident_ops_permissions$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.notifications'::regclass)
     OR has_table_privilege('anon','owner_controls.notifications','SELECT')
     OR has_table_privilege('authenticated','owner_controls.notifications','SELECT')
     OR has_function_privilege('anon','public.owner_controls_update_incident(uuid,text,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_update_incident(uuid,text,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_update_incident(uuid,text,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_incidents_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_incidents_overview()','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_notifications_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_notifications_overview()','EXECUTE')
     OR has_function_privilege('authenticated','public.owner_controls_audit_overview()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.owner_controls_audit_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Incident, notification or audit permissions are not least-privilege';
  END IF;
END;
$incident_ops_permissions$;

DO $incident_ops_fixture$
BEGIN
  INSERT INTO owner_controls.incidents(id,check_key,title,severity,status,occurrences,first_seen_at,last_seen_at,details)
  VALUES('00000000-0000-4000-8000-000000000099','test:owner-controls-incident','Disposable incident fixture','high','open',1,now(),now(),'{"fixture":true}'::jsonb);
END;
$incident_ops_fixture$;

SET ROLE service_role;
DO $incident_ops_behavior$
DECLARE
  v_incident_id uuid := '00000000-0000-4000-8000-000000000099';
  v_notification_id uuid;
  v_result jsonb;
  v_overview jsonb;
BEGIN
  SELECT id INTO v_notification_id FROM owner_controls.notifications
  WHERE incident_id=v_incident_id;
  IF v_notification_id IS NULL OR (SELECT status FROM owner_controls.notifications WHERE id=v_notification_id)<>'unread' THEN
    RAISE EXCEPTION 'New incident did not create an unread owner notification';
  END IF;

  v_result:=public.owner_controls_mark_notification(v_notification_id,'read','00000000-0000-4000-8000-000000000001');
  IF v_result->>'status'<>'read' THEN RAISE EXCEPTION 'Notification could not be marked read'; END IF;

  v_result:=public.owner_controls_update_incident(v_incident_id,'acknowledged','00000000-0000-4000-8000-000000000001');
  IF v_result->>'status'<>'acknowledged'
    OR (SELECT status FROM owner_controls.notifications WHERE id=v_notification_id)<>'read' THEN
    RAISE EXCEPTION 'Incident acknowledgement or notification sync failed';
  END IF;

  v_result:=public.owner_controls_update_incident(v_incident_id,'resolved','00000000-0000-4000-8000-000000000001');
  IF v_result->>'status'<>'resolved'
    OR (SELECT status FROM owner_controls.notifications WHERE id=v_notification_id)<>'resolved' THEN
    RAISE EXCEPTION 'Incident resolution or notification sync failed';
  END IF;

  v_overview:=public.owner_controls_incidents_overview();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_overview->'incidents') AS items(item)
    WHERE item->>'id'=v_incident_id::text AND item->>'status'='resolved') THEN
    RAISE EXCEPTION 'Incident overview did not expose the resolved fixture';
  END IF;

  v_overview:=public.owner_controls_notifications_overview();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_overview->'notifications') AS items(item)
    WHERE item->>'id'=v_notification_id::text AND item->>'status'='resolved') THEN
    RAISE EXCEPTION 'Notification overview did not expose the resolved fixture';
  END IF;

  v_overview:=public.owner_controls_audit_overview();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_overview->'events') AS items(item)
    WHERE item->>'action'='incident_acknowledged')
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_overview->'events') AS items(item)
    WHERE item->>'action'='incident_resolved') THEN
    RAISE EXCEPTION 'Incident owner actions were not written to audit history';
  END IF;

  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='incident-management')<>'Verified healthy'
    OR (SELECT status FROM owner_controls.module_registry WHERE module_key='notification-center')<>'Verified healthy'
    OR (SELECT status FROM owner_controls.module_registry WHERE module_key='audit-logs')<>'Verified healthy' THEN
    RAISE EXCEPTION 'Incident, notification and audit modules did not reflect successful diagnostics';
  END IF;

END;
$incident_ops_behavior$;
RESET ROLE;

DELETE FROM owner_controls.incidents WHERE id='00000000-0000-4000-8000-000000000099';

DO $incident_ops_audit$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM owner_controls.audit_events
    WHERE actor_user_id='00000000-0000-4000-8000-000000000001'
      AND action='notification_marked_read')
    OR NOT EXISTS (SELECT 1 FROM owner_controls.audit_events
    WHERE actor_user_id='00000000-0000-4000-8000-000000000001'
      AND action='incident_acknowledged')
    OR NOT EXISTS (SELECT 1 FROM owner_controls.audit_events
    WHERE actor_user_id='00000000-0000-4000-8000-000000000001'
      AND action='incident_resolved') THEN
    RAISE EXCEPTION 'Owner incident and notification actions lack audit attribution';
  END IF;
END;
$incident_ops_audit$;

SELECT 'owner incident, notification and audit integration tests passed' AS result;

\i supabase/migrations/20261207120000_owner_controls_nova_monitoring.sql

CREATE TABLE IF NOT EXISTS public.nova_request_metrics(
  request_id text,request_class text,provider text,model text,status integer,
  duration_ms integer,ttft_ms integer,created_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.nova_slo_alert_events(
  request_id text,request_class text,provider text,model text,status integer,
  duration_ms integer,ttft_ms integer,duration_threshold_ms integer,
  ttft_threshold_ms integer,breaches text[],created_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.nova_scheduled_tasks(
  id uuid PRIMARY KEY,enabled boolean,next_run_at timestamptz,last_status text,last_run_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.nova_task_runs(
  id uuid PRIMARY KEY,status text,created_at timestamptz
);

INSERT INTO public.nova_request_metrics(request_id,request_class,provider,model,status,duration_ms,ttft_ms,created_at)
VALUES
('owner-controls-nova-test-1','chat','gemini','test-model',200,100,40,now()),
('owner-controls-nova-test-2','chat','gemini','test-model',500,300,80,now());
INSERT INTO public.nova_slo_alert_events(request_id,request_class,provider,model,status,duration_ms,ttft_ms,duration_threshold_ms,ttft_threshold_ms,breaches,created_at)
VALUES('owner-controls-nova-test-2','chat','gemini','test-model',500,300,80,250,100,ARRAY['duration'],now());
INSERT INTO public.nova_scheduled_tasks(id,enabled,next_run_at,last_status,last_run_at)
VALUES('00000000-0000-4000-8000-000000000201',true,now()-interval '10 minutes','failed',now()-interval '1 hour');
INSERT INTO public.nova_task_runs(id,status,created_at)
VALUES('00000000-0000-4000-8000-000000000202','failed',now());

DO $nova_monitoring_permissions$
BEGIN
  IF has_function_privilege('anon','public.owner_controls_nova_monitoring_overview()','EXECUTE')
    OR has_function_privilege('authenticated','public.owner_controls_nova_monitoring_overview()','EXECUTE')
    OR NOT has_function_privilege('service_role','public.owner_controls_nova_monitoring_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Nova monitoring RPC grants are not least-privilege';
  END IF;
END;
$nova_monitoring_permissions$;

SET ROLE service_role;
DO $nova_monitoring_behavior$
DECLARE
  v_report jsonb;
BEGIN
  v_report:=public.owner_controls_nova_monitoring_overview();
  IF v_report->>'status'<>'Failed'
    OR v_report->'requests24h'->>'count'<>'2'
    OR v_report->'requests24h'->>'errors'<>'1'
    OR v_report->'sloAlerts24h'->>'count'<>'1'
    OR v_report->'scheduledTasks'->>'overdue'<>'1'
    OR v_report->'scheduledTasks'->>'failedTaskRuns24h'<>'1' THEN
    RAISE EXCEPTION 'Nova monitoring did not aggregate the isolated failure fixtures: %',v_report;
  END IF;
  IF v_report ? 'prompt' OR v_report ? 'secret' OR v_report ? 'messages'
    OR v_report ? 'memories' OR v_report ? 'attachments' THEN
    RAISE EXCEPTION 'Nova monitoring exposed private content or scheduler secrets';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='nova-ai-monitoring')<>'Failed' THEN
    RAISE EXCEPTION 'Nova monitoring module did not reflect failed telemetry';
  END IF;
END;
$nova_monitoring_behavior$;
RESET ROLE;

DELETE FROM public.nova_request_metrics WHERE request_id LIKE 'owner-controls-nova-test-%';
DELETE FROM public.nova_slo_alert_events WHERE request_id='owner-controls-nova-test-2';
DELETE FROM public.nova_scheduled_tasks WHERE id='00000000-0000-4000-8000-000000000201';
DELETE FROM public.nova_task_runs WHERE id='00000000-0000-4000-8000-000000000202';

SELECT 'owner Nova monitoring integration tests passed' AS result;

\i supabase/migrations/20261207120000_owner_controls_nova_monitoring.sql

CREATE TABLE IF NOT EXISTS public.nova_request_metrics(
  request_id text,request_class text,provider text,model text,status integer,
  duration_ms integer,ttft_ms integer,created_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.nova_slo_alert_events(
  request_id text,request_class text,provider text,model text,status integer,
  duration_ms integer,ttft_ms integer,duration_threshold_ms integer,
  ttft_threshold_ms integer,breaches text[],created_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.nova_scheduled_tasks(
  id uuid PRIMARY KEY,enabled boolean,next_run_at timestamptz,last_status text,last_run_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.nova_task_runs(
  id uuid PRIMARY KEY,status text,created_at timestamptz
);

INSERT INTO public.nova_request_metrics(request_id,request_class,provider,model,status,duration_ms,ttft_ms,created_at)
VALUES
('owner-controls-nova-test-1','chat','gemini','test-model',200,100,40,now()),
('owner-controls-nova-test-2','chat','gemini','test-model',500,300,80,now());
INSERT INTO public.nova_slo_alert_events(request_id,request_class,provider,model,status,duration_ms,ttft_ms,duration_threshold_ms,ttft_threshold_ms,breaches,created_at)
VALUES('owner-controls-nova-test-2','chat','gemini','test-model',500,300,80,250,100,ARRAY['duration'],now());
INSERT INTO public.nova_scheduled_tasks(id,enabled,next_run_at,last_status,last_run_at)
VALUES('00000000-0000-4000-8000-000000000201',true,now()-interval '10 minutes','failed',now()-interval '1 hour');
INSERT INTO public.nova_task_runs(id,status,created_at)
VALUES('00000000-0000-4000-8000-000000000202','failed',now());

DO $nova_monitoring_permissions$
BEGIN
  IF has_function_privilege('anon','public.owner_controls_nova_monitoring_overview()','EXECUTE')
    OR has_function_privilege('authenticated','public.owner_controls_nova_monitoring_overview()','EXECUTE')
    OR NOT has_function_privilege('service_role','public.owner_controls_nova_monitoring_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Nova monitoring RPC grants are not least-privilege';
  END IF;
END;
$nova_monitoring_permissions$;

SET ROLE service_role;
DO $nova_monitoring_behavior$
DECLARE
  v_report jsonb;
BEGIN
  v_report:=public.owner_controls_nova_monitoring_overview();
  IF v_report->>'status'<>'Failed'
    OR v_report->'requests24h'->>'count'<>'2'
    OR v_report->'requests24h'->>'errors'<>'1'
    OR v_report->'sloAlerts24h'->>'count'<>'1'
    OR v_report->'scheduledTasks'->>'overdue'<>'1'
    OR v_report->'scheduledTasks'->>'failedTaskRuns24h'<>'1' THEN
    RAISE EXCEPTION 'Nova monitoring did not aggregate the isolated failure fixtures: %',v_report;
  END IF;
  IF v_report ? 'prompt' OR v_report ? 'secret' OR v_report ? 'messages'
    OR v_report ? 'memories' OR v_report ? 'attachments' THEN
    RAISE EXCEPTION 'Nova monitoring exposed private content or scheduler secrets';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='nova-ai-monitoring')<>'Failed' THEN
    RAISE EXCEPTION 'Nova monitoring module did not reflect failed telemetry';
  END IF;
END;
$nova_monitoring_behavior$;
RESET ROLE;

DELETE FROM public.nova_request_metrics WHERE request_id LIKE 'owner-controls-nova-test-%';
DELETE FROM public.nova_slo_alert_events WHERE request_id='owner-controls-nova-test-2';
DELETE FROM public.nova_scheduled_tasks WHERE id='00000000-0000-4000-8000-000000000201';
DELETE FROM public.nova_task_runs WHERE id='00000000-0000-4000-8000-000000000202';

SELECT 'owner Nova monitoring integration tests passed' AS result;

\i supabase/migrations/20261207130000_owner_controls_browser_incident_sync.sql

INSERT INTO owner_controls.browser_scan_runs(id,checked_at,browser,status,result_count,passed_count,failed_count)
VALUES('00000000-0000-4000-8000-000000000301',now(),'chromium','failed',18,17,1);
INSERT INTO owner_controls.browser_scan_checks(
  run_id,route,viewport,status,http_status,duration_ms,title_present,body_visible,
  page_errors,failed_assets,horizontal_overflow,reason
) VALUES (
  '00000000-0000-4000-8000-000000000301','/pricing','desktop','failed',500,100,false,false,
  1,0,false,'navigation_or_render_timeout'
);

DO $browser_incident_created$
DECLARE
  v_incident_id uuid;
  v_notification_id uuid;
BEGIN
  SELECT id INTO v_incident_id FROM owner_controls.incidents WHERE check_key='browser:/pricing:desktop' AND status='open';
  SELECT id INTO v_notification_id FROM owner_controls.notifications WHERE incident_id=v_incident_id;
  IF v_incident_id IS NULL OR v_notification_id IS NULL
    OR (SELECT status FROM owner_controls.notifications WHERE id=v_notification_id)<>'unread' THEN
    RAISE EXCEPTION 'Browser failure did not create a deduplicated incident and unread notification';
  END IF;
END;
$browser_incident_created$;

DO $browser_incident_repeat$
DECLARE
  v_notification_id uuid;
  v_result jsonb;
BEGIN
  SELECT id INTO v_notification_id FROM owner_controls.notifications
  WHERE incident_id=(SELECT id FROM owner_controls.incidents WHERE check_key='browser:/pricing:desktop' AND status='open');
  v_result:=public.owner_controls_mark_notification(v_notification_id,'read','00000000-0000-4000-8000-000000000001');
  IF v_result->>'status'<>'read' THEN RAISE EXCEPTION 'Browser incident notification could not be marked read'; END IF;
END;
$browser_incident_repeat$;

UPDATE owner_controls.browser_scan_checks
SET page_errors=2
WHERE run_id='00000000-0000-4000-8000-000000000301' AND route='/pricing' AND viewport='desktop';

DO $browser_incident_reopened$
BEGIN
  IF (SELECT occurrences FROM owner_controls.incidents WHERE check_key='browser:/pricing:desktop' AND status='open')<>2
    OR (SELECT status FROM owner_controls.notifications WHERE notification_key='incident:'||(SELECT id::text FROM owner_controls.incidents WHERE check_key='browser:/pricing:desktop' AND status='open'))<>'unread' THEN
    RAISE EXCEPTION 'Repeated browser failure did not reopen notification urgency';
  END IF;
END;
$browser_incident_reopened$;

UPDATE owner_controls.browser_scan_checks
SET status='passed',http_status=200,title_present=true,body_visible=true,page_errors=0,
  failed_assets=0,horizontal_overflow=false,reason=NULL
WHERE run_id='00000000-0000-4000-8000-000000000301' AND route='/pricing' AND viewport='desktop';

DO $browser_incident_resolved$
BEGIN
  IF EXISTS (SELECT 1 FROM owner_controls.incidents WHERE check_key='browser:/pricing:desktop' AND status IN ('open','acknowledged'))
    OR (SELECT status FROM owner_controls.notifications WHERE notification_key='incident:'||(SELECT id::text FROM owner_controls.incidents WHERE check_key='browser:/pricing:desktop'))<>'resolved' THEN
    RAISE EXCEPTION 'Recovered browser route did not resolve its incident and notification';
  END IF;
END;
$browser_incident_resolved$;

DELETE FROM owner_controls.browser_scan_runs WHERE id='00000000-0000-4000-8000-000000000301';
DELETE FROM owner_controls.incidents WHERE check_key='browser:/pricing:desktop';
SELECT 'browser incident and notification synchronization tests passed' AS result;

\i supabase/migrations/20261207140000_owner_controls_revenue_intelligence.sql

ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS tier text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS amount_major numeric;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS currency text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS country_code text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS billing_period text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS outcome text;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS gateway text;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS currency text;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS country_code text;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS amount_major numeric;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS hash_verified boolean;
ALTER TABLE public.payment_logs ADD COLUMN IF NOT EXISTS created_at timestamptz;

INSERT INTO public.subscriptions(id,status,tier,amount_major,currency,country_code,billing_period,created_at)
VALUES
('00000000-0000-4000-8000-000000000401','active','pro',24.99,'GBP','GB','month',now()),
('00000000-0000-4000-8000-000000000402','created','basic',199,'INR','IN','month',now());
INSERT INTO public.payment_logs(id,outcome,provider,gateway,currency,country_code,amount_major,hash_verified,created_at)
VALUES
('00000000-0000-4000-8000-000000000403','applied','cashfree','cashfree','INR','IN',499,true,now()),
('00000000-0000-4000-8000-000000000404','tampered','cashfree','cashfree','INR','IN',999,false,now());

DO $revenue_permissions$
BEGIN
  IF has_function_privilege('anon','public.owner_controls_revenue_overview()','EXECUTE')
    OR has_function_privilege('authenticated','public.owner_controls_revenue_overview()','EXECUTE')
    OR NOT has_function_privilege('service_role','public.owner_controls_revenue_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Revenue overview RPC grants are not least-privilege';
  END IF;
END;
$revenue_permissions$;

SET ROLE service_role;
DO $revenue_behavior$
DECLARE
  v_report jsonb;
BEGIN
  v_report:=public.owner_controls_revenue_overview();
  IF v_report->>'status'<>'Failed'
    OR v_report->'summary'->>'subscriptions'<>'2'
    OR v_report->'summary'->>'activeSubscriptions'<>'1'
    OR v_report->'summary'->>'paymentEvents'<>'2'
    OR v_report->'summary'->>'appliedPayments'<>'1'
    OR v_report->'summary'->>'tamperedPayments'<>'1'
    OR jsonb_array_length(v_report->'subscriptionGroups')<>2
    OR jsonb_array_length(v_report->'paymentGroups')<>2
    OR jsonb_array_length(v_report->'dailyAppliedPayments30d')<>1 THEN
    RAISE EXCEPTION 'Revenue overview did not aggregate isolated subscription/payment fixtures: %',v_report;
  END IF;
  IF v_report ? 'userId' OR v_report ? 'email' OR v_report ? 'transactionId' OR v_report ? 'raw' THEN
    RAISE EXCEPTION 'Revenue overview exposed private account or provider payload fields';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='revenue-subscription-intelligence')<>'Failed' THEN
    RAISE EXCEPTION 'Revenue module did not reflect tampered payment evidence';
  END IF;
END;
$revenue_behavior$;
RESET ROLE;

DELETE FROM public.subscriptions WHERE id IN ('00000000-0000-4000-8000-000000000401','00000000-0000-4000-8000-000000000402');
DELETE FROM public.payment_logs WHERE id IN ('00000000-0000-4000-8000-000000000403','00000000-0000-4000-8000-000000000404');
SELECT 'owner revenue and subscription integration tests passed' AS result;

\i supabase/migrations/20261207170000_owner_controls_country_operations.sql

DO $country_ops_permissions$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.country_operation_runs'::regclass)
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='owner_controls.country_operation_checks'::regclass)
    OR has_table_privilege('anon','owner_controls.country_operation_runs','SELECT')
    OR has_table_privilege('authenticated','owner_controls.country_operation_checks','SELECT')
    OR has_function_privilege('anon','public.owner_controls_ingest_country_operations(jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.owner_controls_ingest_country_operations(jsonb)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.owner_controls_ingest_country_operations(jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.owner_controls_country_operations_overview()','EXECUTE')
    OR NOT has_function_privilege('service_role','public.owner_controls_country_operations_overview()','EXECUTE') THEN
    RAISE EXCEPTION 'Country operations evidence grants are not least-privilege';
  END IF;
END;
$country_ops_permissions$;

SET ROLE service_role;
DO $country_ops_behavior$
DECLARE
  v_report jsonb;
  v_results jsonb:='[]'::jsonb;
  v_country record;
  v_province text;
  v_key text;
  v_result jsonb;
  v_overview jsonb;
  v_rates jsonb:='{"GB":"2000","AE":"500","AU":"1000","SG":"900"}'::jsonb;
  v_currencies jsonb:='{"IN":"INR","US":"USD","GB":"GBP","AE":"AED","CA":"CAD","AU":"AUD","SG":"SGD"}'::jsonb;
  v_restricted jsonb:='[
    {"key":"india_legacy_adapter_guard","country":"IN","value":"INDIA_LEGACY_ADAPTER_REQUIRED"},
    {"key":"us_jurisdiction_guard","country":"US","value":"JURISDICTION_RULE_REQUIRED"},
    {"key":"canada_province_guard","country":"CA","value":"CANADIAN_PROVINCE_REQUIRED"},
    {"key":"us_issuance_guard","country":"US","value":"disabled"},
    {"key":"canada_issuance_guard","country":"CA","value":"disabled"},
    {"key":"us_tax_calculation_guard","country":"US","value":"JURISDICTION_RULE_REQUIRED"},
    {"key":"canada_tax_calculation_guard","country":"CA","value":"CANADIAN_PROVINCE_REQUIRED"}
  ]'::jsonb;
BEGIN
  v_results:=v_results||jsonb_build_array(jsonb_build_object(
    'checkKey','country_registry_exact_set','country','GLOBAL','status','passed',
    'classification','verified','expected','AE,AU,CA,GB,IN,SG,US','actual','AE,AU,CA,GB,IN,SG,US'
  ));

  FOR v_country IN SELECT key AS code,value AS currency FROM jsonb_each_text(v_currencies)
  LOOP
    FOREACH v_key IN ARRAY ARRAY['workspace_currency','invoice_currency','tax_profile_currency','capability_currency']
    LOOP
      v_results:=v_results||jsonb_build_array(jsonb_build_object(
        'checkKey',v_key,'country',v_country.code,'status','passed',
        'classification','verified','expected',v_country.currency,'actual',v_country.currency
      ));
    END LOOP;
  END LOOP;

  FOR v_country IN SELECT key AS code,value AS rate FROM jsonb_each_text(v_rates)
  LOOP
    FOREACH v_key IN ARRAY ARRAY['standard_rate_rule_available','standard_rate_currency','standard_rate_bps']
    LOOP
      v_results:=v_results||jsonb_build_array(jsonb_build_object(
        'checkKey',v_key,'country',v_country.code,'status','passed',
        'classification','verified',
        'expected',CASE v_key WHEN 'standard_rate_rule_available' THEN 'true' WHEN 'standard_rate_currency' THEN v_currencies->>v_country.code ELSE v_country.rate END,
        'actual',CASE v_key WHEN 'standard_rate_rule_available' THEN 'true' WHEN 'standard_rate_currency' THEN v_currencies->>v_country.code ELSE v_country.rate END
      ));
    END LOOP;
  END LOOP;

  FOREACH v_province IN ARRAY ARRAY['AB','BC','MB','NB','NL','NS','NT','NU','ON','PE','QC','SK','YT']
  LOOP
    v_results:=v_results||jsonb_build_array(
      jsonb_build_object('checkKey','canadian_province_rule_available_'||v_province,'country','CA','status','passed','classification','verified','expected','true','actual','true'),
      jsonb_build_object('checkKey','canadian_province_currency_'||v_province,'country','CA','status','passed','classification','verified','expected','CAD','actual','CAD'),
      jsonb_build_object('checkKey','canadian_province_identity_'||v_province,'country','CA','status','passed','classification','verified','expected',v_province,'actual',v_province),
      jsonb_build_object('checkKey','canadian_province_components_'||v_province,'country','CA','status','passed','classification','verified','expected','true','actual','true')
    );
  END LOOP;

  FOR v_result IN SELECT value FROM jsonb_array_elements(v_restricted)
  LOOP
    v_results:=v_results||jsonb_build_array(jsonb_build_object(
      'checkKey',v_result->>'key','country',v_result->>'country','status','passed',
      'classification','restricted','expected',v_result->>'value','actual',v_result->>'value'
    ));
  END LOOP;

  v_results:=v_results||jsonb_build_array(jsonb_build_object(
    'checkKey','unknown_currency_rejected','country','GLOBAL','status','passed',
    'classification','verified','expected','','actual',''
  ));

  IF jsonb_array_length(v_results)<>101 THEN
    RAISE EXCEPTION 'Country matrix fixture has wrong check count: %',jsonb_array_length(v_results);
  END IF;

  v_report:=jsonb_build_object(
    'checkedAt',now(),'scope','seven-country tax and currency regression',
    'registryVersion','test-fixture','status','Degraded',
    'summary',jsonb_build_object(
      'totalChecks',101,'passedChecks',101,'failedChecks',0,'restrictedChecks',7,
      'countries',jsonb_build_array('IN','US','GB','AE','CA','AU','SG'),
      'currenciesVerified',7,'standardRateCountries',jsonb_build_array('GB','AE','AU','SG'),
      'canadianProvincesVerified',13,'taxIssuanceGatedCountries',jsonb_build_array('IN','US','CA')
    ),
    'limitation','Disposable test fixture; deterministic tax regression is not legal approval.',
    'results',v_results
  );

  v_result:=public.owner_controls_ingest_country_operations(v_report);
  IF v_result->>'status'<>'Degraded' OR v_result->>'resultCount'<>'101'
    OR v_result->>'restrictedCount'<>'7' THEN
    RAISE EXCEPTION 'Country operations evidence did not persist expected summary: %',v_result;
  END IF;
  v_overview:=public.owner_controls_country_operations_overview();
  IF v_overview->'run'->>'status'<>'Degraded'
    OR jsonb_array_length(v_overview->'checks')<>101 THEN
    RAISE EXCEPTION 'Country operations overview did not return complete evidence';
  END IF;
  IF (SELECT status FROM owner_controls.module_registry WHERE module_key='global-country-operations')<>'Degraded' THEN
    RAISE EXCEPTION 'Country operations module did not preserve its restricted status';
  END IF;

  v_report:=jsonb_set(v_report,'{results,0,actual}','"wrong"'::jsonb);
  BEGIN
    PERFORM public.owner_controls_ingest_country_operations(v_report);
    RAISE EXCEPTION 'Inconsistent country matrix unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
END;
$country_ops_behavior$;
RESET ROLE;

SELECT 'owner seven-country operations integration tests passed' AS result;

SET ROLE service_role;
DO $scheduled_owner_diagnostics$
DECLARE
  v_api_results jsonb := '[]'::jsonb;
  v_function text;
  v_api jsonb;
  v_database jsonb;
  v_security jsonb;
BEGIN
  FOREACH v_function IN ARRAY ARRAY[
    'save-invoice','global-invoices','global-quotations',
    'workspace-records','assistant-chat','owner-controls'
  ]
  LOOP
    v_api_results := v_api_results || jsonb_build_array(jsonb_build_object(
      'functionName',v_function,'status','passed','httpStatus',401,
      'durationMs',5,'responseClass','gateway_auth_rejection'
    ));
  END LOOP;

  v_api := public.owner_controls_record_api_diagnostics(now(),v_api_results,NULL);
  IF v_api->>'status'<>'Verified healthy' OR (v_api->>'passedCount')::integer<>6 THEN
    RAISE EXCEPTION 'Scheduled API diagnostics did not record the complete protected-function matrix: %',v_api;
  END IF;

  v_database := public.owner_controls_run_database_diagnostics(NULL);
  IF v_database->>'status' NOT IN ('Verified healthy','Degraded','Failed') THEN
    RAISE EXCEPTION 'Scheduled database diagnostics returned an invalid status: %',v_database;
  END IF;

  v_security := public.owner_controls_run_security_diagnostics(NULL);
  IF v_security->>'status' NOT IN ('Verified healthy','Degraded','Failed') THEN
    RAISE EXCEPTION 'Scheduled security diagnostics returned an invalid status: %',v_security;
  END IF;

END;
$scheduled_owner_diagnostics$;
RESET ROLE;

DO $scheduled_owner_audit_check$
DECLARE v_audit_count integer;
BEGIN
  SELECT count(*)::integer INTO v_audit_count
  FROM owner_controls.audit_events
  WHERE source='github_actions' AND actor_user_id IS NULL
    AND action IN ('api_diagnostics_recorded','database_diagnostics_recorded','security_diagnostics_recorded');
  IF v_audit_count<>3 THEN
    RAISE EXCEPTION 'Automated diagnostics must write three system-attributed audit events; found %',v_audit_count;
  END IF;
END;
$scheduled_owner_audit_check$;

SELECT 'scheduled owner diagnostics integration tests passed' AS result;

SET ROLE service_role;
DO $customer_overview_test$
DECLARE v_customer jsonb;
BEGIN
  v_customer := public.owner_controls_customer_overview();
  IF v_customer->>'status'<>'Degraded'
    OR v_customer->>'indiaStorageAvailable'<>'true'
    OR v_customer->>'globalStorageAvailable'<>'true'
    OR (v_customer->>'totalClientCount')::bigint<>0 THEN
    RAISE EXCEPTION 'Customer overview must return aggregate-only evidence for both storage scopes: %',v_customer;
  END IF;
  IF v_customer ? 'customers' OR v_customer ? 'emails' OR v_customer ? 'names' THEN
    RAISE EXCEPTION 'Customer overview must not return customer records or personal fields';
  END IF;
END;
$customer_overview_test$;
RESET ROLE;

SELECT 'privacy-safe customer overview integration tests passed' AS result;
