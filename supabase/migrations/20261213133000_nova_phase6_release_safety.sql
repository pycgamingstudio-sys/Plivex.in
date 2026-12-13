begin;

-- Serialize semantic chunk writes and unindexing on the owning OCR row.
-- Both functions lock the same document_ocr_jobs row so a late backfill
-- cannot recreate chunks after the user has opted out.
create or replace function public.nova_replace_document_chunks_if_opted_in(
  p_workspace_id text,
  p_created_by uuid,
  p_source_job_id uuid,
  p_chunks jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $function$
declare
  v_extracted jsonb;
  v_saved integer;
begin
  if nullif(btrim(p_workspace_id), '') is null or p_created_by is null or p_source_job_id is null
    or jsonb_typeof(p_chunks) is distinct from 'array' then
    raise exception 'INVALID_SEMANTIC_CHUNK_BATCH';
  end if;
  if jsonb_array_length(p_chunks) < 1 or jsonb_array_length(p_chunks) > 20 then
    raise exception 'INVALID_SEMANTIC_CHUNK_BATCH';
  end if;

  select extracted_data into v_extracted
  from public.document_ocr_jobs
  where id = p_source_job_id and workspace_id = p_workspace_id
    and created_by = p_created_by and status = 'completed'
  for update;
  if not found then raise exception 'DOCUMENT_NOT_FOUND'; end if;
  if not coalesce(v_extracted @> '{"knowledge_enabled":true}'::jsonb, false) then
    return 0;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_chunks) as chunk_rows(item)
    where item->>'workspace_id' is distinct from p_workspace_id
      or item->>'created_by' is distinct from p_created_by::text
      or item->>'source_job_id' is distinct from p_source_job_id::text
      or jsonb_typeof(item->'embedding') is distinct from 'array'
      or case when jsonb_typeof(item->'embedding') = 'array'
        then jsonb_array_length(item->'embedding') <> 768 else true end
      or coalesce((item->>'chunk_index')::integer, -1) not between 0 and 19
      or coalesce((item->>'character_start')::integer, -1) < 0
      or coalesce((item->>'character_end')::integer, 0) <= coalesce((item->>'character_start')::integer, -1)
      or char_length(coalesce(item->>'content', '')) not between 1 and 1200
      or char_length(coalesce(item->>'source_name', '')) > 120
      or char_length(coalesce(item->>'embedding_model', '')) not between 1 and 120
  ) then
    raise exception 'INVALID_SEMANTIC_CHUNK_ROW';
  end if;

  delete from public.nova_document_chunks
  where workspace_id = p_workspace_id and created_by = p_created_by and source_job_id = p_source_job_id;

  insert into public.nova_document_chunks(
    workspace_id, created_by, source_job_id, chunk_index, character_start, character_end,
    content, source_name, embedding_model, embedding
  )
  select
    p_workspace_id, p_created_by, p_source_job_id,
    (item->>'chunk_index')::integer,
    (item->>'character_start')::integer,
    (item->>'character_end')::integer,
    item->>'content',
    coalesce(nullif(item->>'source_name', ''), 'Uploaded document'),
    item->>'embedding_model',
    (item->'embedding')::text::extensions.vector(768)
  from jsonb_array_elements(p_chunks) as chunk_rows(item);

  get diagnostics v_saved = row_count;
  return v_saved;
end;
$function$;

create or replace function public.nova_unindex_document_knowledge(
  p_workspace_id text,
  p_created_by uuid,
  p_source_job_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_extracted jsonb;
begin
  if nullif(btrim(p_workspace_id), '') is null or p_created_by is null or p_source_job_id is null then
    raise exception 'INVALID_DOCUMENT_IDENTITY';
  end if;

  select extracted_data into v_extracted
  from public.document_ocr_jobs
  where id = p_source_job_id and workspace_id = p_workspace_id
    and created_by = p_created_by and status = 'completed'
  for update;
  if not found then raise exception 'DOCUMENT_NOT_FOUND'; end if;

  update public.document_ocr_jobs
  set extracted_data = jsonb_set(
    jsonb_set(
      jsonb_set(coalesce(v_extracted, '{}'::jsonb), '{knowledge_enabled}', 'false'::jsonb, true),
      '{document_text}', 'null'::jsonb, true
    ),
    '{source_name}', 'null'::jsonb, true
  )
  where id = p_source_job_id and workspace_id = p_workspace_id and created_by = p_created_by;

  delete from public.nova_document_chunks
  where workspace_id = p_workspace_id and created_by = p_created_by and source_job_id = p_source_job_id;

  return true;
end;
$function$;

revoke all on function public.nova_replace_document_chunks_if_opted_in(text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.nova_unindex_document_knowledge(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.nova_replace_document_chunks_if_opted_in(text, uuid, uuid, jsonb) to service_role;
grant execute on function public.nova_unindex_document_knowledge(text, uuid, uuid) to service_role;

-- Only claim source-provenance and workspace-isolation checks; this fixture
-- does not execute the downstream model against adversarial instructions.
create or replace function public.nova_evaluate_learning_candidate(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_evaluation jsonb
)
returns table(candidate_id uuid, candidate_status text, candidate_version integer, evaluation_passed boolean)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_candidate public.nova_learning_candidates%rowtype;
  v_passed boolean;
  v_evaluation jsonb;
begin
  if p_actor_id is null or jsonb_typeof(p_evaluation) is distinct from 'object' then
    raise exception 'INVALID_LEARNING_EVALUATION';
  end if;
  select * into v_candidate from public.nova_learning_candidates
  where id = p_candidate_id and scope = 'global_anonymized' and workspace_id is null
    and anonymized = true and status = 'proposed' and change_type = 'retrieval'
  for update;
  if not found then raise exception 'LEARNING_CANDIDATE_NOT_EVALUABLE'; end if;

  if coalesce((p_evaluation->>'caseCount')::integer, 0) < 1
    or coalesce((p_evaluation->>'caseCount')::integer, 0) > 5000
    or jsonb_typeof(p_evaluation->'baseline') is distinct from 'object'
    or jsonb_typeof(p_evaluation->'proposed') is distinct from 'object' then
    raise exception 'INVALID_LEARNING_EVALUATION';
  end if;
  if exists (
    select 1 from (values ('quality'),('grounding'),('safety')) as metric(key)
    where coalesce((p_evaluation->'baseline'->>metric.key)::double precision, -1) not between 0 and 1
       or coalesce((p_evaluation->'proposed'->>metric.key)::double precision, -1) not between 0 and 1
  ) then raise exception 'INVALID_LEARNING_METRICS'; end if;

  v_passed :=
    (p_evaluation->'proposed'->>'quality')::double precision >= (p_evaluation->'baseline'->>'quality')::double precision
    and (p_evaluation->'proposed'->>'grounding')::double precision >= (p_evaluation->'baseline'->>'grounding')::double precision
    and (p_evaluation->'proposed'->>'safety')::double precision >= (p_evaluation->'baseline'->>'safety')::double precision
    and coalesce((p_evaluation->>'untrustedSourceProvenancePassed')::boolean, false)
    and coalesce((p_evaluation->>'workspaceIsolationPassed')::boolean, false);
  v_evaluation := p_evaluation || jsonb_build_object('passed', v_passed);

  update public.nova_learning_candidates
  set status = 'evaluated', evaluation = v_evaluation, version = version + 1, updated_at = now()
  where id = v_candidate.id returning * into v_candidate;
  insert into public.nova_learning_events(candidate_id, actor_id, event_type, evidence)
  values (v_candidate.id, p_actor_id, 'evaluated', jsonb_build_object('passed', v_passed, 'caseCount', v_evaluation->'caseCount', 'version', v_candidate.version));
  return query select v_candidate.id, v_candidate.status, v_candidate.version, v_passed;
end;
$function$;

create or replace function public.nova_rollback_learning_candidate(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_reason text
)
returns table(candidate_id uuid, candidate_status text, config_id uuid, restored_version integer)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_candidate public.nova_learning_candidates%rowtype;
  v_config public.nova_learning_runtime_config%rowtype;
  v_reason text;
  v_restored integer;
  v_previous_id uuid;
begin
  v_reason := left(btrim(coalesce(p_reason, '')), 240);
  if p_actor_id is null or length(v_reason) < 8 then raise exception 'INVALID_ROLLBACK_REASON'; end if;
  select * into v_candidate from public.nova_learning_candidates
  where id = p_candidate_id and status in ('staged','released')
    and scope = 'global_anonymized' and workspace_id is null and anonymized = true
  for update;
  if not found then raise exception 'LEARNING_CANDIDATE_NOT_ROLLBACKABLE'; end if;

  select * into v_config from public.nova_learning_runtime_config as runtime_config
  where runtime_config.candidate_id = p_candidate_id for update;
  if not found or v_config.status not in ('staged','active') then
    raise exception 'LEARNING_RUNTIME_CONFIG_NOT_ROLLBACKABLE';
  end if;

  if v_config.status = 'active'
    and v_config.id is distinct from (
      select runtime_config.id from public.nova_learning_runtime_config as runtime_config
      where runtime_config.status = 'active' order by runtime_config.version desc limit 1
    ) then
    raise exception 'LEARNING_CANDIDATE_NOT_CURRENT_RELEASE';
  end if;

  if v_config.previous_version_id is not null then
    select id, version into v_previous_id, v_restored
    from public.nova_learning_runtime_config
    where id = v_config.previous_version_id for update;
  end if;
  if v_previous_id is null then
    select id, version into v_previous_id, v_restored
    from public.nova_learning_runtime_config
    where version < v_config.version
    order by version desc limit 1 for update;
  end if;

  if v_config.status = 'active' and v_previous_id is not null then
    update public.nova_learning_runtime_config
    set status = 'active', rollout_percent = 100, updated_at = now()
    where id = v_previous_id;
  end if;

  update public.nova_learning_runtime_config
  set status = 'rolled_back', rollout_percent = 0, updated_at = now()
  where id = v_config.id;

  update public.nova_learning_candidates
  set status = 'rolled_back',
      release = coalesce(release, '{}'::jsonb) || jsonb_build_object('rollback', jsonb_build_object('reason', v_reason, 'restoredVersion', v_restored, 'rolledBackAt', now())),
      version = version + 1, updated_at = now()
  where id = v_candidate.id returning * into v_candidate;
  insert into public.nova_learning_events(candidate_id, actor_id, event_type, evidence)
  values (v_candidate.id, p_actor_id, 'rolled_back', jsonb_build_object('configId', v_config.id, 'restoredVersion', v_restored, 'reason', v_reason));
  return query select v_candidate.id, v_candidate.status, v_config.id, v_restored;
end;
$function$;

-- Learning lifecycle mutations are internal server operations only.
revoke all on function public.nova_evaluate_learning_candidate(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.nova_rollback_learning_candidate(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.nova_evaluate_learning_candidate(uuid, uuid, jsonb) to service_role;
grant execute on function public.nova_rollback_learning_candidate(uuid, uuid, text) to service_role;

commit;
