-- Store bounded official-source excerpts only for changed pages and expose lexical signals for owner review.
-- This is source triage, not legal interpretation and never publishes tax rules.

CREATE OR REPLACE FUNCTION global.record_tax_source_observation(
  p_source_key text, p_checked_at timestamptz, p_http_status integer,
  p_content_sha256 text, p_etag text DEFAULT NULL, p_last_modified text DEFAULT NULL,
  p_error_code text DEFAULT NULL, p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, global
AS $$
DECLARE
  v_source global.tax_source_watchlist%ROWTYPE;
  v_status text;
  v_observation_id uuid;
  v_candidate_id uuid;
  v_previous text;
BEGIN
  SELECT * INTO v_source FROM global.tax_source_watchlist
   WHERE source_key = p_source_key AND active = true FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or inactive tax source'; END IF;
  IF p_checked_at IS NULL OR p_checked_at > now() + interval '5 minutes'
     OR p_checked_at < now() - interval '2 days' THEN
    RAISE EXCEPTION 'Invalid observation timestamp';
  END IF;
  IF jsonb_typeof(COALESCE(p_metadata,'{}'::jsonb)) <> 'object'
     OR pg_column_size(COALESCE(p_metadata,'{}'::jsonb)) > 4096 THEN
    RAISE EXCEPTION 'Invalid observation metadata';
  END IF;
  IF p_http_status IS NOT NULL AND (p_http_status < 100 OR p_http_status > 599) THEN
    RAISE EXCEPTION 'Invalid HTTP status';
  END IF;
  IF p_content_sha256 IS NOT NULL AND p_content_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid content hash';
  END IF;

  v_previous := v_source.last_content_sha256;
  v_status := CASE
    WHEN p_error_code IS NOT NULL OR p_http_status IS NULL OR p_http_status < 200 OR p_http_status >= 400 THEN 'unavailable'
    WHEN p_content_sha256 IS NULL THEN 'invalid_response'
    WHEN v_previous IS NOT NULL AND v_previous <> p_content_sha256 THEN 'changed'
    ELSE 'unchanged'
  END;

  INSERT INTO global.tax_source_observations
    (source_key,checked_at,status,http_status,content_sha256,previous_sha256,etag,last_modified,error_code,metadata)
  VALUES
    (p_source_key,p_checked_at,v_status,p_http_status,p_content_sha256,v_previous,p_etag,p_last_modified,p_error_code,
    CASE WHEN v_status='changed' OR EXISTS (
      SELECT 1 FROM global.tax_change_candidates c
      WHERE c.source_key=p_source_key AND c.detected_sha256=p_content_sha256 AND c.status IN ('pending_review','approved_for_analysis')
    ) THEN COALESCE(p_metadata,'{}'::jsonb)
      ELSE COALESCE(p_metadata,'{}'::jsonb) - 'sourceExcerpt' - 'documentTitle' - 'preliminaryAnalysis' END)
  RETURNING id INTO v_observation_id;

  UPDATE global.tax_source_watchlist SET
    last_checked_at=p_checked_at, last_http_status=p_http_status,
    last_content_sha256=CASE WHEN v_status IN ('unchanged','changed') THEN p_content_sha256 ELSE last_content_sha256 END,
    etag=p_etag, last_modified=p_last_modified,
    last_changed_at=CASE WHEN v_status='changed' THEN p_checked_at ELSE last_changed_at END,
    last_error_code=CASE WHEN v_status='unavailable' THEN COALESCE(p_error_code,'http_error') ELSE NULL END,
    updated_at=now()
  WHERE source_key=p_source_key;

  IF v_status='changed' THEN
    INSERT INTO global.tax_change_candidates(source_key,observation_id,previous_sha256,detected_sha256,source_url)
    VALUES(p_source_key,v_observation_id,v_previous,p_content_sha256,v_source.source_url)
    RETURNING id INTO v_candidate_id;
  ELSIF v_status='unchanged' THEN
    UPDATE global.tax_change_candidates
    SET observation_id=v_observation_id
    WHERE source_key=p_source_key AND detected_sha256=p_content_sha256 AND status IN ('pending_review','approved_for_analysis');
  END IF;
  RETURN jsonb_build_object('observationId',v_observation_id,'status',v_status,'candidateId',v_candidate_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_agti_review_queue()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls, global
AS $$
  SELECT jsonb_build_object(
    'sources', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'sourceKey', s.source_key,
        'countryCode', s.country_code,
        'jurisdiction', s.jurisdiction,
        'authority', s.authority,
        'category', s.category,
        'sourceUrl', s.source_url,
        'coverageNote', s.coverage_note,
        'lastCheckedAt', s.last_checked_at,
        'lastHttpStatus', s.last_http_status,
        'lastErrorCode', s.last_error_code,
        'lastChangedAt', s.last_changed_at
      ) ORDER BY s.country_code, s.authority, s.source_key)
      FROM global.tax_source_watchlist s WHERE s.active
    ), '[]'::jsonb),
    'candidates', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id,
        'sourceKey', c.source_key,
        'countryCode', s.country_code,
        'jurisdiction', s.jurisdiction,
        'authority', s.authority,
        'category', s.category,
        'sourceUrl', c.source_url,
        'detectedAt', c.detected_at,
        'previousSha256', c.previous_sha256,
        'detectedSha256', c.detected_sha256,
        'status', c.status,
        'reviewNote', c.review_note,
        'sourceExcerpt', o.metadata->>'sourceExcerpt',
        'documentTitle', o.metadata->>'documentTitle',
        'preliminaryAnalysis', o.metadata->'preliminaryAnalysis'
      ) ORDER BY c.detected_at DESC)
      FROM (
        SELECT * FROM global.tax_change_candidates
        WHERE status='pending_review'
        ORDER BY detected_at DESC
        LIMIT 50
      ) c
      JOIN global.tax_source_watchlist s ON s.source_key=c.source_key
      JOIN global.tax_source_observations o ON o.id=c.observation_id
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION global.record_tax_source_observation(text,timestamptz,integer,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.owner_controls_agti_review_queue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_agti_review_queue() TO service_role;


CREATE OR REPLACE FUNCTION public.owner_controls_agti_nova_context()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls, global
AS $$
  SELECT jsonb_build_object(
    'sources', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'sourceKey', s.source_key,
        'countryCode', s.country_code,
        'jurisdiction', s.jurisdiction,
        'authority', s.authority,
        'category', s.category,
        'sourceUrl', s.source_url,
        'lastCheckedAt', s.last_checked_at,
        'lastHttpStatus', s.last_http_status
      ) ORDER BY s.country_code, s.authority, s.source_key)
      FROM global.tax_source_watchlist s WHERE s.active
    ), '[]'::jsonb),
    'candidates', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id,
        'sourceKey', c.source_key,
        'countryCode', s.country_code,
        'jurisdiction', s.jurisdiction,
        'authority', s.authority,
        'category', s.category,
        'sourceUrl', c.source_url,
        'detectedAt', c.detected_at,
        'status', c.status,
        'reviewNote', c.review_note,
        'documentTitle', o.metadata->>'documentTitle',
        'sourceExcerpt', o.metadata->>'sourceExcerpt',
        'preliminaryAnalysis', o.metadata->'preliminaryAnalysis'
      ) ORDER BY c.detected_at DESC)
      FROM (
        SELECT * FROM global.tax_change_candidates
        WHERE status IN ('pending_review','approved_for_analysis')
        ORDER BY detected_at DESC
        LIMIT 8
      ) c
      JOIN global.tax_source_watchlist s ON s.source_key=c.source_key
      JOIN global.tax_source_observations o ON o.id=c.observation_id
    ), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.owner_controls_agti_nova_context() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_agti_nova_context() TO service_role;
