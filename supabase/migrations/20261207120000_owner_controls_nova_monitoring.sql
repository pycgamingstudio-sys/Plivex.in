-- Read-only Nova AI reliability telemetry. Never returns prompts, message bodies or scheduler secrets.
CREATE OR REPLACE FUNCTION public.owner_controls_nova_monitoring_overview()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog,public,owner_controls
AS $$
DECLARE
  v_checked_at timestamptz := now();
  v_request_count integer := 0;
  v_error_count integer := 0;
  v_avg_duration numeric;
  v_p95_duration numeric;
  v_avg_ttft numeric;
  v_latest_request timestamptz;
  v_slo_count integer := 0;
  v_latest_slo timestamptz;
  v_enabled_tasks integer := 0;
  v_overdue_tasks integer := 0;
  v_failed_tasks integer := 0;
  v_task_run_count integer := 0;
  v_failed_task_runs integer := 0;
  v_provider_breakdown jsonb := '[]'::jsonb;
  v_slo_breakdown jsonb := '[]'::jsonb;
  v_status text := 'Untested';
  v_summary text;
  v_configured boolean := true;
BEGIN
  IF to_regclass('public.nova_request_metrics') IS NULL
    OR to_regclass('public.nova_slo_alert_events') IS NULL
    OR to_regclass('public.nova_scheduled_tasks') IS NULL
    OR to_regclass('public.nova_task_runs') IS NULL THEN
    v_configured := false;
  ELSE
    SELECT count(*)::integer,
      count(*) FILTER (WHERE status>=400)::integer,
      round(avg(duration_ms)),
      percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms),
      round(avg(ttft_ms)),
      max(created_at)
    INTO v_request_count,v_error_count,v_avg_duration,v_p95_duration,v_avg_ttft,v_latest_request
    FROM public.nova_request_metrics
    WHERE created_at>=v_checked_at-interval '24 hours';

    SELECT max(created_at) INTO v_latest_request FROM public.nova_request_metrics;

    SELECT count(*)::integer,max(created_at)
    INTO v_slo_count,v_latest_slo
    FROM public.nova_slo_alert_events
    WHERE created_at>=v_checked_at-interval '24 hours';

    SELECT count(*) FILTER (WHERE enabled)::integer,
      count(*) FILTER (WHERE enabled AND next_run_at IS NOT NULL AND next_run_at<v_checked_at)::integer,
      count(*) FILTER (WHERE enabled AND lower(coalesce(last_status,'')) IN ('failed','error'))::integer
    INTO v_enabled_tasks,v_overdue_tasks,v_failed_tasks
    FROM public.nova_scheduled_tasks;

    SELECT count(*)::integer,
      count(*) FILTER (WHERE lower(coalesce(status,'')) IN ('failed','error'))::integer
    INTO v_task_run_count,v_failed_task_runs
    FROM public.nova_task_runs
    WHERE created_at>=v_checked_at-interval '24 hours';

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'provider',provider,
      'model',model,
      'requestClass',request_class,
      'requests',request_count,
      'errors',error_count,
      'avgDurationMs',avg_duration_ms
    ) ORDER BY request_count DESC),'[]'::jsonb)
    INTO v_provider_breakdown
    FROM (
      SELECT provider,model,request_class,
        count(*)::integer AS request_count,
        count(*) FILTER (WHERE status>=400)::integer AS error_count,
        round(avg(duration_ms)) AS avg_duration_ms
      FROM public.nova_request_metrics
      WHERE created_at>=v_checked_at-interval '7 days'
      GROUP BY provider,model,request_class
      ORDER BY count(*) DESC
      LIMIT 20
    ) provider_metrics;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'provider',provider,
      'requestClass',request_class,
      'alerts',alert_count,
      'latestAt',latest_at
    ) ORDER BY alert_count DESC),'[]'::jsonb)
    INTO v_slo_breakdown
    FROM (
      SELECT provider,request_class,count(*)::integer AS alert_count,max(created_at) AS latest_at
      FROM public.nova_slo_alert_events
      WHERE created_at>=v_checked_at-interval '7 days'
      GROUP BY provider,request_class
      ORDER BY count(*) DESC
      LIMIT 20
    ) slo_metrics;
  END IF;

  IF NOT v_configured THEN
    v_status:='Not configured';
  ELSIF v_request_count=0 AND v_slo_count=0 AND v_task_run_count=0 THEN
    v_status:=CASE WHEN v_latest_request IS NULL THEN 'Untested' ELSE 'Stale' END;
  ELSIF v_overdue_tasks>0 OR v_failed_tasks>0 OR v_failed_task_runs>0 THEN
    v_status:='Failed';
  ELSIF v_error_count>0 OR v_slo_count>0 THEN
    v_status:='Degraded';
  ELSIF v_latest_request IS NULL OR v_latest_request<v_checked_at-interval '24 hours' THEN
    v_status:='Stale';
  ELSE
    v_status:='Verified healthy';
  END IF;

  v_summary:=CASE
    WHEN NOT v_configured THEN 'Nova telemetry tables are not fully configured.'
    WHEN v_status='Untested' THEN 'Nova telemetry is configured but no recent request or task-run evidence exists.'
    ELSE format('Last 24 hours: %s requests, %s HTTP errors, %s SLO alerts; %s enabled scheduled tasks, %s overdue and %s failed.',
      v_request_count,v_error_count,v_slo_count,v_enabled_tasks,v_overdue_tasks,v_failed_tasks+v_failed_task_runs)
  END;

  UPDATE owner_controls.module_registry
  SET status=v_status,summary=v_summary,last_checked_at=v_checked_at,updated_at=now()
  WHERE module_key='nova-ai-monitoring';

  RETURN jsonb_build_object(
    'status',v_status,
    'checkedAt',v_checked_at,
    'configured',v_configured,
    'requests24h',jsonb_build_object(
      'count',v_request_count,'errors',v_error_count,
      'averageDurationMs',v_avg_duration,'p95DurationMs',v_p95_duration,
      'averageTimeToFirstTokenMs',v_avg_ttft,'latestAt',v_latest_request
    ),
    'sloAlerts24h',jsonb_build_object('count',v_slo_count,'latestAt',v_latest_slo),
    'scheduledTasks',jsonb_build_object(
      'enabled',v_enabled_tasks,'overdue',v_overdue_tasks,'failed',v_failed_tasks,
      'taskRuns24h',v_task_run_count,'failedTaskRuns24h',v_failed_task_runs
    ),
    'providerBreakdown7d',v_provider_breakdown,
    'sloBreakdown7d',v_slo_breakdown,
    'privacyScope','Aggregated provider/model/request-class metrics only. Prompts, messages, memories, attachments and scheduler secrets are excluded.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_nova_monitoring_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_nova_monitoring_overview() TO service_role;
