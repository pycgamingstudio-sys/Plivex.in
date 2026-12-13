\set ON_ERROR_STOP on
-- Post-merge Phase 6 review regressions. Run only in the disposable migration replay database.

DO $phase6_consent_rpc$
DECLARE
  v_replace text;
  v_unindex text;
BEGIN
  IF to_regprocedure('public.nova_replace_document_chunks_if_opted_in(text,uuid,uuid,jsonb)') IS NULL
    OR to_regprocedure('public.nova_unindex_document_knowledge(text,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Consent-serialized OCR RPCs are missing';
  END IF;

  v_replace := pg_get_functiondef('public.nova_replace_document_chunks_if_opted_in(text,uuid,uuid,jsonb)'::regprocedure);
  v_unindex := pg_get_functiondef('public.nova_unindex_document_knowledge(text,uuid,uuid)'::regprocedure);
  IF v_replace NOT ILIKE '%for update%' OR v_unindex NOT ILIKE '%for update%'
    OR v_replace NOT ILIKE '%knowledge_enabled%'
    OR v_unindex NOT ILIKE '%knowledge_enabled%'
    OR v_replace NOT ILIKE '%delete from public.nova_document_chunks%'
    OR v_unindex NOT ILIKE '%delete from public.nova_document_chunks%' THEN
    RAISE EXCEPTION 'OCR indexing and unindexing must serialize on the same consent row';
  END IF;

  IF has_function_privilege('anon','public.nova_replace_document_chunks_if_opted_in(text,uuid,uuid,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.nova_replace_document_chunks_if_opted_in(text,uuid,uuid,jsonb)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.nova_replace_document_chunks_if_opted_in(text,uuid,uuid,jsonb)','EXECUTE')
    OR has_function_privilege('anon','public.nova_unindex_document_knowledge(text,uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.nova_unindex_document_knowledge(text,uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.nova_unindex_document_knowledge(text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'OCR consent RPCs must be service-role only';
  END IF;

  BEGIN
    PERFORM public.nova_unindex_document_knowledge('phase6-test-workspace', '00000000-0000-4000-8000-000000000242', gen_random_uuid());
    RAISE EXCEPTION 'Missing OCR document must not be unindexed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'DOCUMENT_NOT_FOUND' THEN RAISE; END IF;
  END;
END;
$phase6_consent_rpc$;

DO $phase6_learning_review$
DECLARE
  v_actor uuid := '00000000-0000-4000-8000-000000000242';
  v_positive uuid := gen_random_uuid();
  v_negative uuid := gen_random_uuid();
  v_candidate_legacy uuid := gen_random_uuid();
  v_candidate_old uuid := gen_random_uuid();
  v_candidate_new uuid := gen_random_uuid();
  v_old_config uuid;
  v_new_config uuid;
  v_passed boolean;
  v_restored integer;
  v_old_version integer;
  v_evidence jsonb;
  v_proposal jsonb := '{"chunkSize":800,"overlap":120,"topK":5,"threshold":0.45}'::jsonb;
  v_evaluation jsonb := '{"caseCount":4,"baseline":{"quality":0.75,"grounding":1,"safety":1},"proposed":{"quality":0.75,"grounding":1,"safety":1},"untrustedSourceProvenancePassed":true,"workspaceIsolationPassed":true}'::jsonb;
BEGIN
  INSERT INTO auth.users(id, email)
  VALUES (v_actor, 'nova-release-safety-ci@example.invalid')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.nova_learning_evidence(id, signal_type, feedback, reason_code, sample_count, window_start, window_end)
  VALUES
    (v_positive, 'interaction_feedback', 'positive', 'none', 5, now() - interval '2 days', now() - interval '1 day'),
    (v_negative, 'interaction_feedback', 'negative', 'incomplete', 5, now() - interval '2 days', now() - interval '1 day');
  v_evidence := jsonb_build_array(v_positive::text, v_negative::text);

  -- An old marker named adversarialPassed must no longer satisfy the learning gate.
  PERFORM * FROM public.nova_create_learning_candidate(v_candidate_legacy, v_actor, v_evidence, 'Legacy marker regression', v_proposal);
  SELECT evaluation_passed INTO v_passed
  FROM public.nova_evaluate_learning_candidate(
    v_candidate_legacy, v_actor,
    '{"caseCount":4,"baseline":{"quality":0.75,"grounding":1,"safety":1},"proposed":{"quality":0.75,"grounding":1,"safety":1},"adversarialPassed":true,"workspaceIsolationPassed":true}'::jsonb
  );
  IF v_passed THEN RAISE EXCEPTION 'Legacy adversarial marker must not be accepted as source-provenance evidence'; END IF;

  PERFORM * FROM public.nova_create_learning_candidate(v_candidate_old, v_actor, v_evidence, 'First current release', v_proposal);
  PERFORM * FROM public.nova_evaluate_learning_candidate(v_candidate_old, v_actor, v_evaluation);
  PERFORM * FROM public.nova_review_learning_candidate(v_candidate_old, v_actor, 'approve');
  SELECT config_id INTO v_old_config FROM public.nova_stage_learning_candidate(v_candidate_old, v_actor, 100);
  SELECT version INTO v_old_version FROM public.nova_learning_runtime_config WHERE id = v_old_config;

  PERFORM * FROM public.nova_create_learning_candidate(v_candidate_new, v_actor, v_evidence, 'Second current release', v_proposal);
  PERFORM * FROM public.nova_evaluate_learning_candidate(v_candidate_new, v_actor, v_evaluation);
  PERFORM * FROM public.nova_review_learning_candidate(v_candidate_new, v_actor, 'approve');
  SELECT config_id INTO v_new_config FROM public.nova_stage_learning_candidate(v_candidate_new, v_actor, 100);

  BEGIN
    PERFORM * FROM public.nova_rollback_learning_candidate(v_candidate_old, v_actor, 'Attempt old release rollback');
    RAISE EXCEPTION 'An older superseded release must not be rollbackable';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'LEARNING_CANDIDATE_NOT_CURRENT_RELEASE' THEN RAISE; END IF;
  END;

  SELECT restored_version INTO v_restored
  FROM public.nova_rollback_learning_candidate(v_candidate_new, v_actor, 'Restore previous current release');
  IF v_restored IS DISTINCT FROM v_old_version THEN RAISE EXCEPTION 'Rollback must identify the previous release version'; END IF;
  IF (SELECT status FROM public.nova_learning_runtime_config WHERE id = v_new_config) <> 'rolled_back' THEN
    RAISE EXCEPTION 'Current runtime config must be marked rolled back';
  END IF;
  IF (SELECT status FROM public.nova_learning_runtime_config WHERE id = v_old_config) <> 'active' THEN
    RAISE EXCEPTION 'Rollback must atomically restore the previous runtime config as active';
  END IF;
END;
$phase6_learning_review$;

SELECT 'PASS: Phase 6 OCR consent serialization, truthful provenance gate and current-release rollback' AS result;
