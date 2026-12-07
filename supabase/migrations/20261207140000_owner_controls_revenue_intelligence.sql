-- Read-only, privacy-safe revenue and subscription aggregates. Amounts remain separated by currency.
CREATE OR REPLACE FUNCTION public.owner_controls_revenue_overview()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog,public,owner_controls
AS $$
DECLARE
  v_checked_at timestamptz := now();
  v_subscription_count integer := 0;
  v_active_subscriptions integer := 0;
  v_created_subscriptions integer := 0;
  v_failed_subscriptions integer := 0;
  v_tampered_subscriptions integer := 0;
  v_payment_count integer := 0;
  v_applied_payments integer := 0;
  v_failed_payments integer := 0;
  v_tampered_payments integer := 0;
  v_unverified_applied integer := 0;
  v_subscription_groups jsonb := '[]'::jsonb;
  v_payment_groups jsonb := '[]'::jsonb;
  v_daily_payments jsonb := '[]'::jsonb;
  v_status text := 'Untested';
  v_configured boolean := true;
BEGIN
  IF to_regclass('public.subscriptions') IS NULL OR to_regclass('public.payment_logs') IS NULL THEN
    v_configured:=false;
  ELSE
    SELECT count(*)::integer,
      count(*) FILTER (WHERE status::text='active')::integer,
      count(*) FILTER (WHERE status::text='created')::integer,
      count(*) FILTER (WHERE status::text='failed')::integer,
      count(*) FILTER (WHERE status::text='tampered')::integer
    INTO v_subscription_count,v_active_subscriptions,v_created_subscriptions,
      v_failed_subscriptions,v_tampered_subscriptions
    FROM public.subscriptions;

    SELECT count(*)::integer,
      count(*) FILTER (WHERE outcome::text='applied')::integer,
      count(*) FILTER (WHERE outcome::text='failed')::integer,
      count(*) FILTER (WHERE outcome::text='tampered')::integer,
      count(*) FILTER (WHERE outcome::text='applied' AND hash_verified IS DISTINCT FROM true)::integer
    INTO v_payment_count,v_applied_payments,v_failed_payments,v_tampered_payments,v_unverified_applied
    FROM public.payment_logs;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'status',status,'tier',tier,'currency',currency,'countryCode',country_code,
      'billingPeriod',billing_period,'count',record_count,'amountMajor',amount_major
    ) ORDER BY status,tier,currency,country_code,billing_period),'[]'::jsonb)
    INTO v_subscription_groups
    FROM (
      SELECT status::text AS status,tier::text AS tier,currency,country_code,billing_period,
        count(*)::integer AS record_count,round(sum(amount_major),2) AS amount_major
      FROM public.subscriptions
      GROUP BY status::text,tier::text,currency,country_code,billing_period
      ORDER BY count(*) DESC
      LIMIT 100
    ) subscription_metrics;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'provider',provider,'outcome',outcome,'currency',currency,'countryCode',country_code,
      'count',record_count,'appliedAmountMajor',applied_amount_major,
      'hashVerifiedCount',hash_verified_count,'hashUnverifiedCount',hash_unverified_count
    ) ORDER BY record_count DESC),'[]'::jsonb)
    INTO v_payment_groups
    FROM (
      SELECT COALESCE(provider,gateway,'unknown') AS provider,outcome::text AS outcome,
        currency,country_code,count(*)::integer AS record_count,
        round(sum(amount_major) FILTER (WHERE outcome::text='applied'),2) AS applied_amount_major,
        count(*) FILTER (WHERE outcome::text='applied' AND hash_verified IS TRUE)::integer AS hash_verified_count,
        count(*) FILTER (WHERE outcome::text='applied' AND hash_verified IS DISTINCT FROM true)::integer AS hash_unverified_count
      FROM public.payment_logs
      GROUP BY COALESCE(provider,gateway,'unknown'),outcome::text,currency,country_code
      ORDER BY count(*) DESC
      LIMIT 100
    ) payment_metrics;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'day',payment_day,'currency',currency,'countryCode',country_code,
      'count',record_count,'amountMajor',amount_major
    ) ORDER BY payment_day DESC,currency),'[]'::jsonb)
    INTO v_daily_payments
    FROM (
      SELECT created_at::date AS payment_day,currency,country_code,
        count(*)::integer AS record_count,round(sum(amount_major),2) AS amount_major
      FROM public.payment_logs
      WHERE outcome::text='applied' AND created_at>=v_checked_at-interval '30 days'
      GROUP BY created_at::date,currency,country_code
      ORDER BY created_at::date DESC
      LIMIT 90
    ) daily_metrics;
  END IF;

  IF NOT v_configured THEN
    v_status:='Not configured';
  ELSIF v_subscription_count=0 AND v_payment_count=0 THEN
    v_status:='Untested';
  ELSIF v_tampered_subscriptions>0 OR v_tampered_payments>0 THEN
    v_status:='Failed';
  ELSIF v_unverified_applied>0 THEN
    v_status:='Degraded';
  ELSE
    v_status:='Verified healthy';
  END IF;

  UPDATE owner_controls.module_registry
  SET status=v_status,
    summary=CASE
      WHEN NOT v_configured THEN 'Subscription or payment ledger tables are unavailable.'
      WHEN v_status='Untested' THEN 'Ledger tables are configured but no subscription or payment events are recorded.'
      ELSE format('%s subscriptions (%s active); %s payment events (%s applied, %s failed, %s tampered, %s applied without verified signature evidence). Currency totals remain separate.',
        v_subscription_count,v_active_subscriptions,v_payment_count,v_applied_payments,
        v_failed_payments,v_tampered_payments,v_unverified_applied)
    END,
    last_checked_at=v_checked_at,updated_at=now()
  WHERE module_key='revenue-subscription-intelligence';

  RETURN jsonb_build_object(
    'status',v_status,'checkedAt',v_checked_at,'configured',v_configured,
    'summary',jsonb_build_object(
      'subscriptions',v_subscription_count,'activeSubscriptions',v_active_subscriptions,
      'createdSubscriptions',v_created_subscriptions,'failedSubscriptions',v_failed_subscriptions,
      'tamperedSubscriptions',v_tampered_subscriptions,'paymentEvents',v_payment_count,
      'appliedPayments',v_applied_payments,'failedPayments',v_failed_payments,
      'tamperedPayments',v_tampered_payments,'unverifiedAppliedPayments',v_unverified_applied
    ),
    'subscriptionGroups',v_subscription_groups,
    'paymentGroups',v_payment_groups,
    'dailyAppliedPayments30d',v_daily_payments,
    'accountingNote','Amounts are grouped by their recorded currency and are never summed across currencies. Active subscription amounts are shown by billing period; no MRR/ARR conversion is inferred.',
    'privacyScope','Aggregated counts and amounts only. User IDs, emails, phone numbers, transaction IDs, provider raw payloads and messages are excluded.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_revenue_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_revenue_overview() TO service_role;
