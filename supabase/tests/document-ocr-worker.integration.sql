-- Disposable integration assertions for the Main Workspace OCR worker RPCs.
-- Run only in the isolated migration-replay database.
DO $ocr_worker_privileges$
DECLARE
  fn text;
  signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.claim_document_ocr_job(uuid)',
    'public.claim_document_ocr_jobs(integer)',
    'public.complete_document_ocr_job(uuid,jsonb,text)',
    'public.fail_document_ocr_job(uuid,text)'
  ] LOOP
    IF has_function_privilege('anon', signature, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute OCR worker RPC %', signature;
    END IF;
    IF has_function_privilege('authenticated', signature, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated can execute OCR worker RPC %', signature;
    END IF;
    IF NOT has_function_privilege('service_role', signature, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role cannot execute OCR worker RPC %', signature;
    END IF;
  END LOOP;

  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  BEGIN
    PERFORM public.claim_document_ocr_jobs(0);
    RAISE EXCEPTION 'OCR batch size validation did not reject zero';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;
  BEGIN
    PERFORM public.claim_document_ocr_job('00000000-0000-4000-8000-000000000001'::uuid);
    RAISE EXCEPTION 'OCR single-job claim unexpectedly found a missing job';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN
    NULL;
  END;
  BEGIN
    PERFORM public.complete_document_ocr_job('00000000-0000-4000-8000-000000000001'::uuid, NULL, 'test-model');
    RAISE EXCEPTION 'OCR completion accepted a null extraction payload';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;
  BEGIN
    PERFORM public.fail_document_ocr_job('00000000-0000-4000-8000-000000000001'::uuid, NULL);
    RAISE EXCEPTION 'OCR failure accepted an empty error code';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;

  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  BEGIN
    PERFORM public.claim_document_ocr_jobs(1);
    RAISE EXCEPTION 'authenticated JWT passed OCR worker authorization';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
  BEGIN
    PERFORM public.claim_document_ocr_job('00000000-0000-4000-8000-000000000001'::uuid);
    RAISE EXCEPTION 'authenticated JWT passed OCR single-job authorization';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
  BEGIN
    PERFORM public.complete_document_ocr_job('00000000-0000-4000-8000-000000000001'::uuid, '{}'::jsonb, 'test-model');
    RAISE EXCEPTION 'authenticated JWT passed OCR completion authorization';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
  BEGIN
    PERFORM public.fail_document_ocr_job('00000000-0000-4000-8000-000000000001'::uuid, 'test-error');
    RAISE EXCEPTION 'authenticated JWT passed OCR failure authorization';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
END
$ocr_worker_privileges$;

-- Exercise the complete bounded retry and completion lifecycle with synthetic rows.
INSERT INTO auth.users (id,email,raw_user_meta_data,raw_app_meta_data)
VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','ocr-worker-fixture@example.test','{}'::jsonb,'{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

SET ROLE service_role;
INSERT INTO public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
VALUES ('nova-ocr-worker-fixture','IN','en-IN','INR','dddddddd-dddd-4ddd-8ddd-dddddddddddd')
ON CONFLICT (workspace_id) DO NOTHING;

INSERT INTO public.document_ocr_jobs(id,workspace_id,created_by,document_type,storage_path,mime_type,status,attempt_count,max_attempts)
VALUES
 ('dddddddd-dddd-4ddd-8ddd-dddddddddd01','nova-ocr-worker-fixture','dddddddd-dddd-4ddd-8ddd-dddddddddddd','invoice','nova-ocr-worker-fixture/retry','application/pdf','queued',0,3),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddd02','nova-ocr-worker-fixture','dddddddd-dddd-4ddd-8ddd-dddddddddddd','receipt','nova-ocr-worker-fixture/complete','image/png','queued',0,3),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddd03','nova-ocr-worker-fixture','dddddddd-dddd-4ddd-8ddd-dddddddddddd','invoice','nova-ocr-worker-fixture/stale','application/pdf','processing',1,3)
ON CONFLICT (id) DO NOTHING;

DO $ocr_lifecycle$
DECLARE
  v_job public.document_ocr_jobs;
  v_count integer;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  v_job := public.claim_document_ocr_job('dddddddd-dddd-4ddd-8ddd-dddddddddd01');
  IF v_job.status<>'processing' OR v_job.attempt_count<>1 THEN
    RAISE EXCEPTION 'First OCR claim did not acquire attempt 1: %',v_job;
  END IF;
  v_job := public.fail_document_ocr_job(v_job.id,'synthetic_provider_timeout');
  IF v_job.status<>'queued' OR v_job.attempt_count<>1 OR v_job.error_code IS NOT NULL THEN
    RAISE EXCEPTION 'Retryable OCR failure was not requeued: %',v_job;
  END IF;
  v_job := public.claim_document_ocr_job(v_job.id);
  IF v_job.status<>'processing' OR v_job.attempt_count<>2 THEN
    RAISE EXCEPTION 'Second OCR claim did not acquire attempt 2: %',v_job;
  END IF;
  v_job := public.fail_document_ocr_job(v_job.id,'synthetic_provider_timeout');
  v_job := public.claim_document_ocr_job(v_job.id);
  IF v_job.status<>'processing' OR v_job.attempt_count<>3 THEN
    RAISE EXCEPTION 'Third OCR claim did not acquire attempt 3: %',v_job;
  END IF;
  v_job := public.fail_document_ocr_job(v_job.id,'synthetic_provider_timeout');
  IF v_job.status<>'failed' OR v_job.error_code<>'synthetic_provider_timeout' THEN
    RAISE EXCEPTION 'OCR job did not stop after max attempts: %',v_job;
  END IF;

  v_job := public.claim_document_ocr_job('dddddddd-dddd-4ddd-8ddd-dddddddddd02');
  v_job := public.complete_document_ocr_job(v_job.id,'{"total":1250,"confidence":0.98}'::jsonb,'synthetic-test-model');
  IF v_job.status<>'completed' OR v_job.extracted_data->>'total'<>'1250'
     OR v_job.model_name<>'synthetic-test-model' OR v_job.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'OCR completion did not persist reviewed extraction: %',v_job;
  END IF;

  UPDATE public.document_ocr_jobs
  SET locked_at=now()-interval '20 minutes'
  WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddd03';
  SELECT count(*) INTO v_count
  FROM public.claim_document_ocr_jobs(5)
  WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddd03'
    AND status='processing' AND attempt_count=2;
  IF v_count<>1 THEN
    RAISE EXCEPTION 'Expired OCR lease was not recovered atomically';
  END IF;
END
$ocr_lifecycle$;
RESET ROLE;

