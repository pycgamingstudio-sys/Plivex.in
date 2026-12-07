-- Owner-only aggregate customer storage verification.
-- No customer rows or personal fields are returned; this is not a CRUD or tenant-isolation certification.

CREATE OR REPLACE FUNCTION public.owner_controls_customer_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, global
AS $$
DECLARE
  v_india_present boolean := to_regclass('public.clients') IS NOT NULL;
  v_global_present boolean := to_regclass('global.clients') IS NOT NULL;
  v_india_count bigint := 0;
  v_global_count bigint := 0;
BEGIN
  IF v_india_present THEN
    EXECUTE 'SELECT count(*)::bigint FROM public.clients' INTO v_india_count;
  END IF;
  IF v_global_present THEN
    EXECUTE 'SELECT count(*)::bigint FROM global.clients' INTO v_global_count;
  END IF;

  RETURN jsonb_build_object(
    'checkedAt', now(),
    'status', CASE WHEN v_india_present AND v_global_present THEN 'Degraded' ELSE 'Failed' END,
    'indiaStorageAvailable', v_india_present,
    'globalStorageAvailable', v_global_present,
    'indiaClientCount', v_india_count,
    'globalClientCount', v_global_count,
    'totalClientCount', v_india_count + v_global_count,
    'scope', 'Aggregate record counts only. Customer CRUD workflows, access controls and tenant isolation are not certified by this check.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_customer_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_customer_overview() TO service_role;
