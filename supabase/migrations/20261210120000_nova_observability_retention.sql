-- Bounded retention for privacy-minimized Nova operational telemetry.
-- The data is intentionally short-lived: request metrics 90 days, SLO events 180 days.
BEGIN;

CREATE OR REPLACE FUNCTION public.purge_nova_observability_history()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_request_metrics_deleted integer := 0;
  v_slo_alerts_deleted integer := 0;
  v_completed_at timestamptz := clock_timestamp();
BEGIN
  DELETE FROM public.nova_request_metrics
  WHERE created_at < v_completed_at - interval '90 days';
  GET DIAGNOSTICS v_request_metrics_deleted = ROW_COUNT;

  DELETE FROM public.nova_slo_alert_events
  WHERE created_at < v_completed_at - interval '180 days';
  GET DIAGNOSTICS v_slo_alerts_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'deletedRequestMetrics', v_request_metrics_deleted,
    'deletedSloAlerts', v_slo_alerts_deleted,
    'requestMetricsRetentionDays', 90,
    'sloAlertsRetentionDays', 180,
    'completedAt', v_completed_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.purge_nova_observability_history() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_nova_observability_history() TO service_role, postgres;

DO $schedule$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'plivex-nova-observability-retention'
  ) THEN
    PERFORM cron.schedule(
      'plivex-nova-observability-retention',
      '17 3 * * *',
      'SELECT public.purge_nova_observability_history();'
    );
  END IF;
END;
$schedule$;

COMMENT ON FUNCTION public.purge_nova_observability_history() IS
  'Daily bounded retention: delete privacy-minimized Nova request metrics older than 90 days and SLO breach events older than 180 days. Service-role/cron only.';

COMMIT;
