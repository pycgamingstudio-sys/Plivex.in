-- Reference only. No business rows or reviewer identities. Not a production migration.
DO $guard$
BEGIN
 IF current_database() <> 'plivex_migration_replay' THEN RAISE EXCEPTION 'QA database required'; END IF;
 INSERT INTO global.tax_rule_versions(country_code,jurisdiction_id,currency_code,tax_code,version,treatment,effective_from,reviewed_on,reviewed_by,source_url,components,status)
 VALUES ('IN','IN','INR','GST_18','baseline-2026-11-22','standard','2017-07-01','2026-11-30','QA copy of reviewed reference, identity omitted','https://cbic-gst.gov.in/gst-goods-services-rates.html',
 '[{"id":"GST_18","name":"standard","source":"https://cbic-gst.gov.in/gst-goods-services-rates.html","rateBps":1800,"inputType":"standard","baselineOnly":true,"inputRatePercent":18}]'::jsonb,'verified')
 ON CONFLICT DO NOTHING;
END $guard$;
