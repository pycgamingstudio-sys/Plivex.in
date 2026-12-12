-- Expose AGTI monitoring health to the private owner dashboard only.
UPDATE global.tax_source_watchlist
SET source_url='https://www.cbic.gov.in/',
    coverage_note='Official CBIC announcements and central indirect-tax updates; consult the CBIC Tax Information Portal for specific Acts, Rules and Notifications.',
    updated_at=now()
WHERE source_key='IN-CBIC-TAX-INFO';

CREATE OR REPLACE FUNCTION public.agti_get_source_watch_overview()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, global
AS $$
  WITH source_stats AS (
    SELECT
      count(*) FILTER (WHERE active)::integer AS source_count,
      count(*) FILTER (WHERE active AND last_checked_at >= now() - interval '36 hours')::integer AS observed_count,
      count(*) FILTER (
        WHERE active AND (
          last_error_code IS NOT NULL OR last_http_status IS NULL
          OR last_http_status < 200 OR last_http_status >= 400
        )
      )::integer AS unavailable_count,
      count(*) FILTER (WHERE active AND (last_checked_at IS NULL OR last_checked_at < now() - interval '36 hours'))::integer AS stale_count,
      max(last_checked_at) FILTER (WHERE active) AS last_run_at
    FROM global.tax_source_watchlist
  ),
  review_stats AS (
    SELECT count(*)::integer AS pending_review_count
    FROM global.tax_change_candidates WHERE status='pending_review'
  ),
  result AS (
    SELECT
      s.source_count, s.observed_count, s.unavailable_count, s.stale_count,
      s.last_run_at, r.pending_review_count,
      CASE
        WHEN s.source_count=0 THEN 'Not configured'
        WHEN s.observed_count=0 THEN 'Untested'
        WHEN s.stale_count>0 THEN 'Stale'
        WHEN s.unavailable_count>0 THEN 'Degraded'
        WHEN s.observed_count=s.source_count THEN 'Verified healthy'
        ELSE 'Untested'
      END AS status
    FROM source_stats s CROSS JOIN review_stats r
  )
  SELECT jsonb_build_object(
    'status', status,
    'sourceCount', source_count,
    'observedCount', observed_count,
    'unavailableCount', unavailable_count,
    'staleCount', stale_count,
    'pendingReviewCount', pending_review_count,
    'lastRunAt', last_run_at,
    'summary', format(
      'Daily official-source watch: %s of %s sources checked in the last 36 hours; %s unavailable, %s stale and %s change candidates awaiting review. Page changes are not verified tax-law changes.',
      observed_count, source_count, unavailable_count, stale_count, pending_review_count
    )
  )
  FROM result;
$$;

REVOKE ALL ON FUNCTION public.agti_get_source_watch_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agti_get_source_watch_overview() TO service_role;
