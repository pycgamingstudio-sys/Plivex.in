\set ON_ERROR_STOP on
-- Disposable acceptance checks for the workspace-scoped durable business insight feed.
DO $business_insight_privileges$
DECLARE v_def text; v_list_def text; v_ack_def text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='workspace_business_insights' AND c.relrowsecurity
  ) THEN RAISE EXCEPTION 'Business insight feed must have RLS enabled'; END IF;
  IF has_table_privilege('anon','public.workspace_business_insights','SELECT')
    OR has_table_privilege('anon','public.workspace_business_insights','INSERT')
    OR has_table_privilege('authenticated','public.workspace_business_insights','SELECT')
    OR has_table_privilege('authenticated','public.workspace_business_insights','INSERT')
  THEN RAISE EXCEPTION 'Client roles must not access the insight storage table directly'; END IF;
  IF NOT has_table_privilege('service_role','public.workspace_business_insights','INSERT')
    OR NOT has_table_privilege('service_role','public.workspace_business_insights','SELECT')
  THEN RAISE EXCEPTION 'Service role must persist and inspect insights'; END IF;
  IF has_table_privilege('anon','public.workspace_business_insights_cron_config','SELECT')
    OR has_table_privilege('authenticated','public.workspace_business_insights_cron_config','SELECT')
    OR NOT has_table_privilege('service_role','public.workspace_business_insights_cron_config','SELECT')
  THEN RAISE EXCEPTION 'Cron token must be private from clients and readable only by the trusted scheduler role'; END IF;
  IF NOT has_function_privilege('service_role','public.persist_workspace_business_insights(text,date,jsonb,boolean)','EXECUTE')
    OR has_function_privilege('authenticated','public.persist_workspace_business_insights(text,date,jsonb,boolean)','EXECUTE')
  THEN RAISE EXCEPTION 'Insight persistence must be service-role-only'; END IF;
  IF NOT has_function_privilege('authenticated','public.main_workspace_list_business_insights(text,integer)','EXECUTE')
    OR has_function_privilege('anon','public.main_workspace_list_business_insights(text,integer)','EXECUTE')
  THEN RAISE EXCEPTION 'Insight feed RPC must be authenticated-only'; END IF;
  IF NOT has_function_privilege('authenticated','public.main_workspace_acknowledge_business_insight(text,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.main_workspace_acknowledge_business_insight(text,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Acknowledgement RPC must be authenticated-only'; END IF;
  SELECT pg_get_functiondef('public.persist_workspace_business_insights(text,date,jsonb,boolean)'::regprocedure) INTO v_def;
  SELECT pg_get_functiondef('public.main_workspace_list_business_insights(text,integer)'::regprocedure) INTO v_list_def;
  SELECT pg_get_functiondef('public.main_workspace_acknowledge_business_insight(text,uuid)'::regprocedure) INTO v_ack_def;
  IF position('coverage_limited' in v_def)=0 OR position('service_role_required' in v_def)=0 THEN
    RAISE EXCEPTION 'Persistence must reject non-service callers and preserve limited-coverage status';
  END IF;
  IF position('has_ws_role' in v_list_def)=0 OR position('workspace_id=p_workspace_id' in v_list_def)=0 THEN
    RAISE EXCEPTION 'Insight feed must enforce workspace membership and scope';
  END IF;
  IF position('has_ws_role' in v_ack_def)=0 OR position('workspace_id=p_workspace_id' in v_ack_def)=0 THEN
    RAISE EXCEPTION 'Acknowledgement must enforce workspace membership and scope';
  END IF;
  IF position('status=''resolved''' in v_def)=0 THEN
    RAISE EXCEPTION 'Resolved alert lifecycle must be persisted';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='plivex-workspace-business-insights-sweep') THEN
    RAISE EXCEPTION 'Six-hourly business insight sweep is not scheduled';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.workspace_business_insights_cron_config WHERE singleton=true AND length(secret)>=32) THEN
    RAISE EXCEPTION 'Private cron secret was not stored in the RLS-locked config table';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='plivex-workspace-business-insights-sweep' AND command LIKE '%workspace_business_insights_cron_config%') THEN
    RAISE EXCEPTION 'Scheduled job must retrieve the private secret from the locked config table at runtime';
  END IF;
END
$business_insight_privileges$;

SELECT 'PASS: durable insight storage, RLS, RPC permissions, coverage safety and scheduled sweep' AS result;
