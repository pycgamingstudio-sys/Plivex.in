\set ON_ERROR_STOP on
-- Disposable acceptance checks for Phase 6 privacy boundaries and durable learning primitives.

DO $phase6_schema$
DECLARE
  v_table text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
    WHERE e.extname='vector' AND n.nspname='extensions'
  ) THEN RAISE EXCEPTION 'pgvector must be installed in extensions'; END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'nova_document_chunks','nova_agent_workflows','nova_agent_workflow_events',
    'nova_interaction_feedback','nova_learning_candidates','nova_learning_events',
    'nova_learning_evidence','nova_learning_runtime_config'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=v_table AND c.relrowsecurity
    ) THEN RAISE EXCEPTION 'RLS is required on %',v_table; END IF;
    IF has_table_privilege('anon','public.'||v_table,'SELECT')
      OR has_table_privilege('anon','public.'||v_table,'INSERT')
      OR has_table_privilege('anon','public.'||v_table,'UPDATE')
      OR has_table_privilege('anon','public.'||v_table,'DELETE')
      OR has_table_privilege('authenticated','public.'||v_table,'SELECT')
      OR has_table_privilege('authenticated','public.'||v_table,'INSERT')
      OR has_table_privilege('authenticated','public.'||v_table,'UPDATE')
      OR has_table_privilege('authenticated','public.'||v_table,'DELETE') THEN
      RAISE EXCEPTION 'Client roles must not access % directly',v_table;
    END IF;
    IF NOT has_table_privilege('service_role','public.'||v_table,'SELECT') THEN
      RAISE EXCEPTION 'service_role must be able to read %',v_table;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='nova_interaction_feedback'
      AND column_name IN ('prompt','response','message_content','customer_email','workspace_name')
  ) THEN RAISE EXCEPTION 'Interaction feedback must not store conversation content or customer PII'; END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name IN ('nova_learning_evidence','nova_learning_runtime_config')
      AND column_name IN ('workspace_id','created_by','user_id','customer_email')
  ) THEN RAISE EXCEPTION 'Global learning evidence/config must not carry workspace or user identifiers'; END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='nova_learning_single_staged_config_idx') THEN
    RAISE EXCEPTION 'Only one staged retrieval candidate must be allowed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='nova_learning_candidates' AND column_name='change_summary'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='nova_learning_candidates' AND column_name='proposal'
  ) THEN RAISE EXCEPTION 'Learning candidates must persist bounded proposals'; END IF;
END;
$phase6_schema$;

DO $phase6_function_privileges$
DECLARE
  v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.nova_match_document_chunks(extensions.vector,text,text,uuid,double precision,integer)',
    'public.nova_create_agent_workflow(text,uuid,text,text,integer,text,timestamp with time zone,jsonb)',
    'public.nova_transition_agent_workflow(uuid,text,uuid,integer,text,integer,timestamp with time zone,jsonb,text,jsonb)',
    'public.nova_create_learning_candidate(uuid,uuid,jsonb,text,jsonb)',
    'public.nova_evaluate_learning_candidate(uuid,uuid,jsonb)',
    'public.nova_review_learning_candidate(uuid,uuid,text)',
    'public.nova_stage_learning_candidate(uuid,uuid,integer)',
    'public.nova_set_learning_rollout(uuid,uuid,integer)',
    'public.nova_rollback_learning_candidate(uuid,uuid,text)',
    'public.nova_collect_learning_evidence(timestamp with time zone,timestamp with time zone)'
  ] LOOP
    IF has_function_privilege('anon',v_signature,'EXECUTE')
      OR has_function_privilege('authenticated',v_signature,'EXECUTE')
      OR NOT has_function_privilege('service_role',v_signature,'EXECUTE') THEN
      RAISE EXCEPTION 'Least-privilege function grants failed for %',v_signature;
    END IF;
  END LOOP;
END;
$phase6_function_privileges$;


DO $phase6_learning_evidence_collector$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.nova_collect_learning_evidence(timestamptz,timestamptz)'::regprocedure)
  INTO v_definition;
  IF v_definition NOT ILIKE '%having count(*) >= 5%'
    OR v_definition NOT ILIKE '%group by f.feedback%'
    OR v_definition ILIKE '%message_id%'
    OR v_definition ILIKE '%workspace_id%' THEN
    RAISE EXCEPTION 'Learning evidence collector must retain only thresholded feedback/reason aggregates';
  END IF;
END;
$phase6_learning_evidence_collector$;


DO $phase6_learning_evidence_execution$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.nova_collect_learning_evidence(now() - interval '1 hour', now() - interval '1 minute');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Empty feedback window must not create learning evidence';
  END IF;

  BEGIN
    PERFORM * FROM public.nova_collect_learning_evidence(now() - interval '8 days', now() - interval '1 minute');
    RAISE EXCEPTION 'Overlong learning evidence windows must be rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'INVALID_LEARNING_EVIDENCE_WINDOW' THEN RAISE; END IF;
  END;
END;
$phase6_learning_evidence_execution$;


DO $phase6_learning_candidate_lifecycle$
DECLARE
  v_actor uuid := '00000000-0000-4000-8000-000000000241';
  v_positive uuid := gen_random_uuid();
  v_negative uuid := gen_random_uuid();
  v_candidate_one uuid := gen_random_uuid();
  v_candidate_two uuid := gen_random_uuid();
  v_config_one uuid;
  v_config_two uuid;
  v_status text;
  v_version integer;
  v_rollout integer;
  v_restored integer;
  v_evidence jsonb;
  v_proposal jsonb := '{"chunkSize":800,"overlap":120,"topK":5,"threshold":0.45}'::jsonb;
  v_evaluation jsonb := '{"caseCount":25,"baseline":{"quality":0.8,"grounding":0.9,"safety":1},"proposed":{"quality":0.82,"grounding":0.91,"safety":1},"adversarialPassed":true,"workspaceIsolationPassed":true}'::jsonb;
BEGIN
  INSERT INTO auth.users(id, email)
  VALUES (v_actor, 'nova-learning-ci@example.invalid')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.nova_learning_evidence(
    id, signal_type, feedback, reason_code, sample_count, window_start, window_end
  ) VALUES
    (v_positive, 'interaction_feedback', 'positive', 'none', 5, now() - interval '2 days', now() - interval '1 day'),
    (v_negative, 'interaction_feedback', 'negative', 'incomplete', 5, now() - interval '2 days', now() - interval '1 day');
  v_evidence := jsonb_build_array(v_positive::text, v_negative::text);

  -- Establish a known active retrieval configuration to prove rollback restores it.
  PERFORM * FROM public.nova_create_learning_candidate(
    v_candidate_one, v_actor, v_evidence, 'Baseline retrieval configuration', v_proposal
  );
  PERFORM * FROM public.nova_evaluate_learning_candidate(v_candidate_one, v_actor, v_evaluation);
  PERFORM * FROM public.nova_review_learning_candidate(v_candidate_one, v_actor, 'approve');
  SELECT config_id INTO v_config_one
  FROM public.nova_stage_learning_candidate(v_candidate_one, v_actor, 100);

  SELECT status INTO v_status FROM public.nova_learning_runtime_config WHERE id = v_config_one;
  IF v_status <> 'active' THEN RAISE EXCEPTION 'First approved candidate must establish active config'; END IF;

  -- Exercise proposal -> offline evaluation -> explicit approval -> staged rollout -> adjustment -> rollback.
  PERFORM * FROM public.nova_create_learning_candidate(
    v_candidate_two, v_actor, v_evidence, 'Test staged retrieval candidate', v_proposal
  );
  PERFORM * FROM public.nova_evaluate_learning_candidate(v_candidate_two, v_actor, v_evaluation);
  PERFORM * FROM public.nova_review_learning_candidate(v_candidate_two, v_actor, 'approve');
  SELECT config_id INTO v_config_two
  FROM public.nova_stage_learning_candidate(v_candidate_two, v_actor, 10);

  SELECT config_id, rollout_percent INTO v_config_two, v_rollout
  FROM public.nova_set_learning_rollout(v_candidate_two, v_actor, 25);
  IF v_rollout <> 25 THEN RAISE EXCEPTION 'Staged rollout must retain the requested 25 percent'; END IF;

  SELECT restored_version INTO v_restored
  FROM public.nova_rollback_learning_candidate(v_candidate_two, v_actor, 'CI verified rollback');
  IF v_restored IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Rollback must restore the previous active version'; END IF;

  SELECT status INTO v_status FROM public.nova_learning_candidates WHERE id = v_candidate_two;
  IF v_status <> 'rolled_back' THEN RAISE EXCEPTION 'Candidate must persist rolled_back status'; END IF;
  SELECT status INTO v_status FROM public.nova_learning_runtime_config WHERE id = v_config_two;
  IF v_status <> 'rolled_back' THEN RAISE EXCEPTION 'Runtime config must persist rolled_back status'; END IF;
  SELECT version INTO v_version FROM public.nova_learning_runtime_config WHERE id = v_config_one AND status = 'active';
  IF v_version <> 1 THEN RAISE EXCEPTION 'Previous active retrieval config must remain available'; END IF;
  IF (SELECT count(*) FROM public.nova_learning_events WHERE candidate_id = v_candidate_two
      AND event_type IN ('proposed','evaluated','approved','staged','rolled_back')) <> 5 THEN
    RAISE EXCEPTION 'Every learning lifecycle transition must be audited';
  END IF;
END;
$phase6_learning_candidate_lifecycle$;

SELECT 'PASS: Phase 6 vector, workspace-scoped checkpoints, privacy-minimized feedback, anonymized learning and service-role-only RPC grants' AS result;
