-- Keep the AGTI department status synchronized with real official-source observations.
-- This is monitoring metadata only; it never changes tax rules or invoice snapshots.

CREATE OR REPLACE FUNCTION public.owner_controls_sync_agti_module_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls, global
AS $$
DECLARE
  v_total integer;
  v_fresh integer;
  v_unavailable integer;
  v_stale integer;
  v_status text;
  v_checked_at timestamptz;
BEGIN
  SELECT
    count(*) FILTER (WHERE active)::integer,
    count(*) FILTER (WHERE active AND last_checked_at >= now() - interval '36 hours')::integer,
    count(*) FILTER (WHERE active AND (
      last_error_code IS NOT NULL OR last_http_status IS NULL
      OR last_http_status < 200 OR last_http_status >= 400
    ))::integer,
    count(*) FILTER (WHERE active AND (
      last_checked_at IS NULL OR last_checked_at < now() - interval '36 hours'
    ))::integer,
    max(last_checked_at) FILTER (WHERE active)
  INTO v_total, v_fresh, v_unavailable, v_stale, v_checked_at
  FROM global.tax_source_watchlist;

  v_status := CASE
    WHEN v_total = 0 THEN 'Not configured'
    WHEN v_fresh = 0 THEN 'Untested'
    WHEN v_stale > 0 THEN 'Stale'
    WHEN v_unavailable > 0 THEN 'Degraded'
    ELSE 'Verified healthy'
  END;

  UPDATE owner_controls.module_registry
  SET status = v_status,
      summary = format(
        'Official-source monitoring: %s/%s active sources checked in the last 36 hours; %s unavailable, %s stale. Page changes are review signals, not verified legal changes or automatic tax publication.',
        v_fresh, v_total, v_unavailable, v_stale
      ),
      last_checked_at = v_checked_at,
      updated_at = now()
  WHERE module_key = 'agti';

  RETURN jsonb_build_object(
    'status', v_status,
    'sourceCount', v_total,
    'observedCount', v_fresh,
    'unavailableCount', v_unavailable,
    'staleCount', v_stale,
    'lastCheckedAt', v_checked_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_sync_agti_module_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_sync_agti_module_status() TO service_role;
