-- Real module coverage registry and owner-only AGTI review queue.
-- This adds monitoring metadata only. It never changes tax rules or invoice snapshots.

CREATE TABLE IF NOT EXISTS owner_controls.module_registry (
  module_key text PRIMARY KEY,
  display_name text NOT NULL,
  department text NOT NULL,
  status text NOT NULL DEFAULT 'Untested'
    CHECK (status IN ('Verified healthy','Degraded','Failed','Untested','Stale','Unavailable','Not configured')),
  summary text NOT NULL,
  target_interval_seconds integer CHECK (target_interval_seconds IS NULL OR target_interval_seconds >= 60),
  evidence_scope text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  last_checked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE owner_controls.module_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_controls.module_registry FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA owner_controls TO service_role;
GRANT SELECT ON owner_controls.module_registry TO service_role;

INSERT INTO owner_controls.module_registry
  (module_key,display_name,department,status,summary,target_interval_seconds,evidence_scope,enabled)
VALUES
  ('executive-overview','Executive Overview','Executive', 'Untested','Aggregated verified company and platform metrics; no fabricated KPIs.',3600,'Verified operational and business records only.',true),
  ('live-system-health','Live System Health','Operations','Untested','Scheduled public HTTP availability evidence only; browser rendering and authenticated flows are not included.',300,'Public HTTP response, status, latency and incident history.',true),
  ('deep-website-scanner','Deep Website Scanner','Quality','Untested','Route and asset discovery plus browser rendering checks are not yet connected.',3600,'Route discovery, browser console, assets and rendering.',true),
  ('button-workflow-verification','Button & Workflow Verification','Quality','Untested','Interactive control and workflow contracts are not yet connected.',900,'Expected action, resulting state and evidence in isolated test data.',true),
  ('invoice-financial-verification','Invoice & Financial Verification','Finance','Untested','Invoice lifecycle and financial calculations are not yet connected to the owner test runner.',3600,'Synthetic isolated invoices, deterministic calculations and document output.',true),
  ('ai-root-cause-detective','AI Root Cause Detective','Intelligence','Untested','Evidence-backed redacted diagnostics are not yet connected.',900,'Redacted logs, traces, commits and test evidence.',true),
  ('ai-repair-engineer','AI Repair Engineer (guided)','Engineering','Not configured','Guided patch and pull-request workflow is not yet configured; production changes require owner approval.',86400,'Proposed source patch, tests, review and explicit approval.',true),
  ('security-operations-center','Security Operations Center','Security','Untested','Automated security evidence is not yet connected to this dashboard.',3600,'Auth, RLS, tenant isolation, dependencies and exposed endpoints.',true),
  ('database-inspector','Database Inspector','Data','Untested','Database health and integrity checks are not yet connected.',3600,'Read-only health, migration, integrity and RLS checks.',true),
  ('api-diagnostics','API Diagnostics','Engineering','Untested','Critical API and Edge Function contract probes are not yet connected.',300,'HTTP/API contracts, latency, error rates and auth behavior.',true),
  ('customer-management','Customer Management','Business','Untested','Owner-only customer support diagnostics are not yet connected.',3600,'Aggregated customer/account status; no customer mutation.',true),
  ('revenue-subscription-intelligence','Revenue & Subscription Intelligence','Business','Untested','Verified subscription and payment reconciliation metrics are not yet connected.',3600,'Provider events reconciled against persisted subscription records.',true),
  ('global-country-operations','Global Country Operations','Regional Operations','Untested','Seven-country workflow and localization verification is not yet connected.',86400,'IN, US, GB, AE, CA, AU and SG coverage.',true),
  ('agti','Autonomous Global Tax Intelligence (AGTI)','Tax Intelligence','Untested','Daily official-source page-change detection only; no verified legal interpretation or tax-rule publication.',86400,'Official source availability, content hashes and owner review queue.',true),
  ('nova-ai-monitoring','Nova AI Monitoring','AI Operations','Untested','Nova request quality, latency and failure evidence are not yet connected.',900,'Redacted request metrics, model routing, timeouts and SLO events.',true),
  ('github-deployment-center','GitHub & Deployment Center','Engineering','Untested','Deployment and commit evidence is not yet connected to the owner dashboard.',300,'Actual deployed SHA, CI, security checks and deployment outcomes.',true),
  ('incident-management','Incident Management','Operations','Untested','Incident history is currently limited to public route availability failures.',300,'Deduplicated incidents, severity, acknowledgement and recovery.',true),
  ('performance-intelligence','Performance Intelligence','Engineering','Untested','Application and API performance telemetry is not yet connected.',900,'Real latency distributions, resource usage and regression evidence.',true),
  ('audit-logs','Audit Logs','Security','Untested','Unified owner and system audit search is not yet connected.',3600,'Actor, action, outcome, timestamp and redacted metadata.',true),
  ('notification-center','Notification Center','Operations','Untested','Owner notification delivery and escalation are not yet connected.',300,'Deduplicated actionable incidents and delivery receipts.',true),
  ('system-configuration','System Configuration','Administration','Untested','Read-only configuration and integration readiness inventory is not yet connected.',86400,'Configuration presence and safe non-secret metadata only.',true)
ON CONFLICT (module_key) DO UPDATE SET
  display_name=EXCLUDED.display_name,
  department=EXCLUDED.department,
  summary=EXCLUDED.summary,
  target_interval_seconds=EXCLUDED.target_interval_seconds,
  evidence_scope=EXCLUDED.evidence_scope,
  enabled=EXCLUDED.enabled,
  updated_at=now();

CREATE OR REPLACE FUNCTION public.owner_controls_modules_overview()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
  SELECT jsonb_build_object(
    'modules', COALESCE(jsonb_agg(jsonb_build_object(
      'key', module_key,
      'name', display_name,
      'department', department,
      'status', status,
      'summary', summary,
      'targetIntervalSeconds', target_interval_seconds,
      'evidenceScope', evidence_scope,
      'enabled', enabled,
      'lastCheckedAt', last_checked_at
    ) ORDER BY department, display_name), '[]'::jsonb),
    'total', count(*)::integer,
    'verified', count(*) FILTER (WHERE status='Verified healthy')::integer,
    'degraded', count(*) FILTER (WHERE status='Degraded')::integer,
    'failed', count(*) FILTER (WHERE status='Failed')::integer,
    'untested', count(*) FILTER (WHERE status='Untested')::integer,
    'notConfigured', count(*) FILTER (WHERE status='Not configured')::integer
  )
  FROM owner_controls.module_registry
  WHERE enabled;
$$;
REVOKE ALL ON FUNCTION public.owner_controls_modules_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_modules_overview() TO service_role;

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
        'reviewNote', c.review_note
      ) ORDER BY c.detected_at DESC)
      FROM (
        SELECT * FROM global.tax_change_candidates
        WHERE status='pending_review'
        ORDER BY detected_at DESC
        LIMIT 50
      ) c
      JOIN global.tax_source_watchlist s ON s.source_key=c.source_key
    ), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.owner_controls_agti_review_queue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_agti_review_queue() TO service_role;

CREATE OR REPLACE FUNCTION public.owner_controls_review_agti_candidate(
  p_candidate_id uuid,
  p_decision text,
  p_note text,
  p_actor_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls, global
AS $$
DECLARE
  v_candidate global.tax_change_candidates%ROWTYPE;
  v_note text;
BEGIN
  IF p_candidate_id IS NULL OR p_actor_user_id IS NULL OR p_decision IS NULL
     OR p_decision NOT IN ('approved_for_analysis','rejected') THEN
    RAISE EXCEPTION 'Invalid AGTI review request' USING ERRCODE='22023';
  END IF;
  v_note := nullif(left(btrim(coalesce(p_note,'')),500),'');
  IF p_decision='approved_for_analysis' AND v_note IS NULL THEN
    v_note := 'Acknowledged for legal/tax analysis only. This does not approve or publish a tax rule.';
  ELSIF p_decision='rejected' AND v_note IS NULL THEN
    v_note := 'Dismissed by the Platform Owner after review.';
  END IF;

  SELECT * INTO v_candidate
  FROM global.tax_change_candidates
  WHERE id=p_candidate_id AND status='pending_review'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending AGTI candidate not found' USING ERRCODE='P0002';
  END IF;

  UPDATE global.tax_change_candidates
  SET status=p_decision, review_note=v_note, reviewed_by=p_actor_user_id, reviewed_at=now()
  WHERE id=p_candidate_id;

  INSERT INTO owner_controls.audit_events(actor_user_id,action,source,outcome,details)
  VALUES (
    p_actor_user_id,
    'agti_candidate_reviewed',
    'owner_dashboard',
    'accepted',
    jsonb_build_object('candidateId',p_candidate_id,'sourceKey',v_candidate.source_key,'decision',p_decision)
  );

  RETURN jsonb_build_object('id',p_candidate_id,'status',p_decision,'reviewedAt',now());
END;
$$;
REVOKE ALL ON FUNCTION public.owner_controls_review_agti_candidate(uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_review_agti_candidate(uuid,text,text,uuid) TO service_role;
