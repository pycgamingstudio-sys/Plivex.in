\set ON_ERROR_STOP on
-- Disposable acceptance test for durable, privacy-minimized Nova SLO alerts.

DO $slo_alert_privileges$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='nova_slo_alert_events' AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'SLO alert table must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','public.nova_slo_alert_events','SELECT')
    OR has_table_privilege('anon','public.nova_slo_alert_events','INSERT')
    OR has_table_privilege('authenticated','public.nova_slo_alert_events','SELECT')
    OR has_table_privilege('authenticated','public.nova_slo_alert_events','INSERT') THEN
    RAISE EXCEPTION 'Client roles must not access platform SLO alert events';
  END IF;
  IF NOT has_table_privilege('service_role','public.nova_slo_alert_events','INSERT')
    OR NOT has_table_privilege('service_role','public.nova_slo_alert_events','SELECT') THEN
    RAISE EXCEPTION 'Service role must persist and inspect SLO alert events';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='nova_slo_alert_events'
      AND column_name IN ('workspace_id','prompt','response_text','customer_email')
  ) THEN
    RAISE EXCEPTION 'SLO alert events must not contain business or prompt payload fields';
  END IF;
END
$slo_alert_privileges$;

SET ROLE service_role;
INSERT INTO public.nova_slo_alert_events(
  request_id,request_class,provider,model,status,duration_ms,ttft_ms,
  duration_threshold_ms,ttft_threshold_ms,breaches,created_at
) VALUES (
  'slo-fixture-001','business','gemini','gemini-3.8-flash',503,18000,6200,
  15000,5000,ARRAY['server_error','duration_slo','ttft_slo'],now()
) ON CONFLICT (request_id) DO NOTHING;

DO $slo_alert_constraints$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.nova_slo_alert_events WHERE request_id='slo-fixture-001';
  IF v_count<>1 THEN RAISE EXCEPTION 'SLO alert event was not persisted exactly once'; END IF;
  BEGIN
    INSERT INTO public.nova_slo_alert_events(
      request_id,request_class,provider,model,status,duration_threshold_ms,ttft_threshold_ms,breaches,created_at
    ) VALUES ('slo-fixture-invalid','unknown','gemini','model',503,15000,5000,ARRAY['arbitrary_payload'],now());
    RAISE EXCEPTION 'Unknown SLO breach label was accepted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$slo_alert_constraints$;
RESET ROLE;

SELECT 'PASS: durable SLO alert privacy, client-role denial, service-role write and breach-label constraints' AS result;


DO $retention_privileges$
BEGIN
  IF has_function_privilege('anon','public.purge_nova_observability_history()','EXECUTE')
    OR has_function_privilege('authenticated','public.purge_nova_observability_history()','EXECUTE')
    OR NOT has_function_privilege('service_role','public.purge_nova_observability_history()','EXECUTE')
    OR NOT has_function_privilege('postgres','public.purge_nova_observability_history()','EXECUTE') THEN
    RAISE EXCEPTION 'Nova retention function grants are not least-privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname='plivex-nova-observability-retention') THEN
    RAISE EXCEPTION 'Daily Nova telemetry retention job was not scheduled';
  END IF;
END
$retention_privileges$;

SET ROLE service_role;
INSERT INTO public.nova_request_metrics(
  request_id,request_class,provider,model,status,duration_ms,ttft_ms,created_at
) VALUES
  ('retention-old-metric','business','gemini','test-model',200,100,20,now()-interval '91 days'),
  ('retention-recent-metric','business','gemini','test-model',200,100,20,now()-interval '1 day')
ON CONFLICT (request_id) DO NOTHING;

INSERT INTO public.nova_slo_alert_events(
  request_id,request_class,provider,model,status,duration_ms,ttft_ms,
  duration_threshold_ms,ttft_threshold_ms,breaches,created_at
) VALUES
  ('retention-old-slo','business','gemini','test-model',503,18000,6000,15000,5000,ARRAY['server_error'],now()-interval '181 days'),
  ('retention-recent-slo','business','gemini','test-model',503,18000,6000,15000,5000,ARRAY['server_error'],now()-interval '1 day')
ON CONFLICT (request_id) DO NOTHING;

DO $retention_behavior$
DECLARE
  v_result jsonb;
BEGIN
  v_result:=public.purge_nova_observability_history();
  IF (v_result->>'deletedRequestMetrics')::integer<>1
    OR (v_result->>'deletedSloAlerts')::integer<>1
    OR (v_result->>'requestMetricsRetentionDays')::integer<>90
    OR (v_result->>'sloAlertsRetentionDays')::integer<>180 THEN
    RAISE EXCEPTION 'Nova retention did not apply its bounded policy: %',v_result;
  END IF;
  IF EXISTS (SELECT 1 FROM public.nova_request_metrics WHERE request_id='retention-old-metric')
    OR EXISTS (SELECT 1 FROM public.nova_slo_alert_events WHERE request_id='retention-old-slo') THEN
    RAISE EXCEPTION 'Expired Nova telemetry rows were not deleted';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.nova_request_metrics WHERE request_id='retention-recent-metric')
    OR NOT EXISTS (SELECT 1 FROM public.nova_slo_alert_events WHERE request_id='retention-recent-slo') THEN
    RAISE EXCEPTION 'Nova retention deleted data inside the documented retention window';
  END IF;
END
$retention_behavior$;
RESET ROLE;

SELECT 'PASS: Nova telemetry retention windows, cron schedule and least-privilege execution' AS result;
