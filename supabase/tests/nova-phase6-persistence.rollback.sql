\set ON_ERROR_STOP on
-- Disposable replay verification only. Never run this against production.
BEGIN;
DROP FUNCTION IF EXISTS public.nova_rollback_learning_candidate(uuid,uuid,text);
DROP FUNCTION IF EXISTS public.nova_unindex_document_knowledge(text,uuid,uuid);
DROP FUNCTION IF EXISTS public.nova_replace_document_chunks_if_opted_in(text,uuid,uuid,jsonb);
DROP FUNCTION IF EXISTS public.nova_set_learning_rollout(uuid,uuid,integer);
DROP FUNCTION IF EXISTS public.nova_stage_learning_candidate(uuid,uuid,integer);
DROP FUNCTION IF EXISTS public.nova_evaluate_learning_candidate(uuid,uuid,jsonb);
DROP FUNCTION IF EXISTS public.nova_create_learning_candidate(uuid,uuid,jsonb,text,jsonb);
DROP FUNCTION IF EXISTS public.nova_review_learning_candidate(uuid,uuid,text);
DROP FUNCTION IF EXISTS public.nova_transition_agent_workflow(uuid,text,uuid,integer,text,integer,timestamp with time zone,jsonb,text,jsonb);
DROP FUNCTION IF EXISTS public.nova_create_agent_workflow(text,uuid,text,text,integer,text,timestamp with time zone,jsonb);
DROP FUNCTION IF EXISTS public.nova_match_document_chunks(extensions.vector,text,text,uuid,double precision,integer);
DROP TABLE IF EXISTS public.nova_learning_runtime_config;
DROP TABLE IF EXISTS public.nova_learning_evidence;
DROP TABLE IF EXISTS public.nova_learning_events;
DROP TABLE IF EXISTS public.nova_learning_candidates;
DROP TABLE IF EXISTS public.nova_agent_workflow_events;
DROP TABLE IF EXISTS public.nova_agent_workflows;
DROP TABLE IF EXISTS public.nova_interaction_feedback;
DROP TABLE IF EXISTS public.nova_document_chunks;
DROP INDEX IF EXISTS public.nova_messages_feedback_identity_idx;
DROP INDEX IF EXISTS public.nova_conversations_workspace_identity_idx;
COMMIT;

DO $phase6_rollback_assertions$
BEGIN
  IF to_regclass('public.nova_document_chunks') IS NOT NULL
    OR to_regclass('public.nova_agent_workflows') IS NOT NULL
    OR to_regclass('public.nova_agent_workflow_events') IS NOT NULL
    OR to_regclass('public.nova_interaction_feedback') IS NOT NULL
    OR to_regclass('public.nova_learning_candidates') IS NOT NULL
    OR to_regclass('public.nova_learning_events') IS NOT NULL
    OR to_regclass('public.nova_learning_evidence') IS NOT NULL
    OR to_regclass('public.nova_learning_runtime_config') IS NOT NULL THEN
    RAISE EXCEPTION 'Phase 6 additive tables were not fully rolled back in disposable replay';
  END IF;
  IF to_regprocedure('public.nova_match_document_chunks(extensions.vector,text,text,uuid,double precision,integer)') IS NOT NULL
    OR to_regprocedure('public.nova_create_learning_candidate(uuid,uuid,jsonb,text,jsonb)') IS NOT NULL
    OR to_regprocedure('public.nova_evaluate_learning_candidate(uuid,uuid,jsonb)') IS NOT NULL
    OR to_regprocedure('public.nova_stage_learning_candidate(uuid,uuid,integer)') IS NOT NULL
    OR to_regprocedure('public.nova_set_learning_rollout(uuid,uuid,integer)') IS NOT NULL
    OR to_regprocedure('public.nova_rollback_learning_candidate(uuid,uuid,text)') IS NOT NULL
    OR to_regprocedure('public.nova_unindex_document_knowledge(text,uuid,uuid)') IS NOT NULL
    OR to_regprocedure('public.nova_replace_document_chunks_if_opted_in(text,uuid,uuid,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Phase 6 RPCs were not fully rolled back in disposable replay';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname IN ('nova_messages_feedback_identity_idx','nova_conversations_workspace_identity_idx')) THEN
    RAISE EXCEPTION 'Phase 6 supporting indexes were not fully rolled back';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='vector') THEN
    RAISE EXCEPTION 'Disposable rollback unexpectedly removed shared pgvector extension';
  END IF;
END;
$phase6_rollback_assertions$;

SELECT 'PASS: Phase 6 additive schema and RPC rollback in disposable replay; shared pgvector extension retained' AS result;
