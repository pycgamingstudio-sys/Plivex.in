-- AGTI source-change evidence only. This migration never edits tax rules or invoice snapshots.
CREATE SCHEMA IF NOT EXISTS global;

CREATE TABLE IF NOT EXISTS global.tax_source_watchlist (
  source_key text PRIMARY KEY,
  country_code text NOT NULL CHECK (country_code IN ('IN','US','GB','AE','CA','AU','SG')),
  jurisdiction text NOT NULL,
  authority text NOT NULL,
  category text NOT NULL,
  source_url text NOT NULL CHECK (source_url LIKE 'https://%'),
  coverage_note text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  last_checked_at timestamptz,
  last_http_status integer CHECK (last_http_status BETWEEN 100 AND 599),
  last_content_sha256 text CHECK (last_content_sha256 IS NULL OR last_content_sha256 ~ '^[a-f0-9]{64}$'),
  etag text,
  last_modified text,
  last_changed_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS global.tax_source_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text NOT NULL REFERENCES global.tax_source_watchlist(source_key),
  checked_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('unchanged','changed','unavailable','invalid_response')),
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  content_sha256 text CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$'),
  previous_sha256 text CHECK (previous_sha256 IS NULL OR previous_sha256 ~ '^[a-f0-9]{64}$'),
  etag text,
  last_modified text,
  error_code text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tax_source_observations_source_time_idx
  ON global.tax_source_observations(source_key, checked_at DESC);

CREATE TABLE IF NOT EXISTS global.tax_change_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text NOT NULL REFERENCES global.tax_source_watchlist(source_key),
  observation_id uuid NOT NULL REFERENCES global.tax_source_observations(id),
  detected_at timestamptz NOT NULL DEFAULT now(),
  previous_sha256 text,
  detected_sha256 text NOT NULL CHECK (detected_sha256 ~ '^[a-f0-9]{64}$'),
  source_url text NOT NULL,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','approved_for_analysis','rejected','closed')),
  review_note text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tax_change_candidates_status_idx
  ON global.tax_change_candidates(status, detected_at DESC);

ALTER TABLE global.tax_source_watchlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE global.tax_source_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE global.tax_change_candidates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON global.tax_source_watchlist, global.tax_source_observations, global.tax_change_candidates FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA global TO service_role;
GRANT SELECT, INSERT, UPDATE ON global.tax_source_watchlist TO service_role;
GRANT SELECT, INSERT ON global.tax_source_observations TO service_role;
GRANT SELECT, INSERT, UPDATE ON global.tax_change_candidates TO service_role;

INSERT INTO global.tax_source_watchlist
  (source_key,country_code,jurisdiction,authority,category,source_url,coverage_note)
VALUES
  ('IN-CBIC-TAX-INFO','IN','IN','Central Board of Indirect Taxes and Customs','notifications','https://taxinformation.cbic.gov.in/','Central indirect-tax notifications; state-specific interpretation still requires review.'),
  ('IN-GST-COUNCIL','IN','IN','GST Council','council-decisions','https://gstcouncil.gov.in/cgst-rate-notification','Council recommendations and central rate-notification index.'),
  ('US-IRS-NEWSROOM','US','US-FEDERAL','Internal Revenue Service','federal-guidance','https://www.irs.gov/newsroom','Federal tax announcements only; excludes state and local sales-tax rules.'),
  ('US-IRS-BUSINESS','US','US-FEDERAL','Internal Revenue Service','business-guidance','https://www.irs.gov/businesses','Federal business-tax guidance only; state/local sales-tax rules remain jurisdiction-specific.'),
  ('GB-VAT-RATES','GB','GB','HM Revenue & Customs','vat-rates','https://www.gov.uk/vat-rates','Published UK VAT rates and scope notes.'),
  ('GB-HMRC-UPDATES','GB','GB','HM Revenue & Customs','official-updates','https://www.gov.uk/government/organisations/hm-revenue-customs','Official HMRC publications and updates.'),
  ('AE-FTA','AE','AE','Federal Tax Authority','tax-legislation','https://tax.gov.ae/en/','Federal UAE tax authority publications; verify each decision and effective date.'),
  ('AE-MOF','AE','AE','UAE Ministry of Finance','tax-policy','https://mof.gov.ae/','Federal tax policy and official announcements.'),
  ('CA-CRA-GST-HST','CA','CA-FEDERAL','Canada Revenue Agency','gst-hst-guidance','https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses.html','Federal GST/HST guidance; province/territory rates and place-of-supply checks remain required.'),
  ('CA-FINANCE-TAX','CA','CA-FEDERAL','Department of Finance Canada','tax-policy','https://www.canada.ca/en/department-finance/programs/tax-policy.html','Federal tax policy announcements; provincial legislation requires separate review.'),
  ('AU-ATO-GST','AU','AU','Australian Taxation Office','gst-guidance','https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst','Australian GST guidance and official ATO updates.'),
  ('AU-TREASURY-TAX','AU','AU','Australian Treasury','tax-policy','https://treasury.gov.au/policy-topics/taxation','Federal tax policy and legislative announcements.'),
  ('SG-IRAS-GST','SG','SG','Inland Revenue Authority of Singapore','gst-guidance','https://www.iras.gov.sg/taxes/goods-services-tax-(gst)','Singapore GST legislation, rates and administrative guidance.'),
  ('SG-MOF-TAX','SG','SG','Ministry of Finance Singapore','tax-policy','https://www.mof.gov.sg/policies/taxes','Government tax-policy and budget announcements.')
ON CONFLICT (source_key) DO UPDATE SET
  country_code=EXCLUDED.country_code, jurisdiction=EXCLUDED.jurisdiction,
  authority=EXCLUDED.authority, category=EXCLUDED.category,
  source_url=EXCLUDED.source_url, coverage_note=EXCLUDED.coverage_note,
  updated_at=now();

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
    (p_source_key,p_checked_at,v_status,p_http_status,p_content_sha256,v_previous,p_etag,p_last_modified,p_error_code,COALESCE(p_metadata,'{}'::jsonb))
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
  END IF;
  RETURN jsonb_build_object('observationId',v_observation_id,'status',v_status,'candidateId',v_candidate_id);
END;
$$;
REVOKE ALL ON FUNCTION global.record_tax_source_observation(text,timestamptz,integer,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.agti_list_active_tax_sources()
RETURNS TABLE(source_key text,country_code text,authority text,category text,source_url text)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, global
AS $$
  SELECT w.source_key,w.country_code,w.authority,w.category,w.source_url
  FROM global.tax_source_watchlist w WHERE w.active = true ORDER BY w.source_key;
$$;
REVOKE ALL ON FUNCTION public.agti_list_active_tax_sources() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agti_list_active_tax_sources() TO service_role;

CREATE OR REPLACE FUNCTION public.agti_record_tax_source_observation(
  p_source_key text,p_checked_at timestamptz,p_http_status integer,
  p_content_sha256 text,p_etag text DEFAULT NULL,p_last_modified text DEFAULT NULL,
  p_error_code text DEFAULT NULL,p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, global
AS $$
  SELECT global.record_tax_source_observation(
    p_source_key,p_checked_at,p_http_status,p_content_sha256,
    p_etag,p_last_modified,p_error_code,p_metadata
  );
$$;
REVOKE ALL ON FUNCTION public.agti_record_tax_source_observation(text,timestamptz,integer,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agti_record_tax_source_observation(text,timestamptz,integer,text,text,text,text,jsonb) TO service_role;
