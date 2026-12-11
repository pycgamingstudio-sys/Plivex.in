-- Phase 6 durable Nova capabilities: tenant-scoped semantic chunks, agent checkpoints and governed learning.
begin;

create schema if not exists extensions;
create extension if not exists vector with schema extensions;

create table if not exists public.nova_document_chunks (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  source_job_id uuid not null,
  chunk_index integer not null check (chunk_index between 0 and 19),
  character_start integer not null check (character_start >= 0),
  character_end integer not null check (character_end > character_start),
  content text not null check (char_length(content) between 1 and 1200),
  source_name text not null default 'Uploaded document' check (char_length(source_name) <= 120),
  embedding_model text not null check (char_length(embedding_model) between 1 and 120),
  embedding extensions.vector(768) not null,
  created_at timestamptz not null default now(),
  unique (source_job_id, chunk_index),
  unique (id, workspace_id, created_by)
);

create index if not exists nova_document_chunks_owner_source_idx
  on public.nova_document_chunks(workspace_id, created_by, source_job_id, chunk_index);
create index if not exists nova_document_chunks_embedding_hnsw_idx
  on public.nova_document_chunks using hnsw (embedding extensions.vector_cosine_ops);

alter table public.nova_document_chunks enable row level security;
revoke all on public.nova_document_chunks from public, anon, authenticated;
grant select, insert, update, delete on public.nova_document_chunks to service_role;

create or replace function public.nova_match_document_chunks(
  p_query_embedding extensions.vector(768),
  p_embedding_model text,
  p_workspace_id text,
  p_created_by uuid,
  p_match_threshold double precision default 0.35,
  p_match_count integer default 8
)
returns table (
  source_id text,
  source_name text,
  document_type text,
  created_at timestamptz,
  chunk_index integer,
  character_start integer,
  character_end integer,
  content text,
  similarity double precision
)
language sql
stable
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $function$
  select
    c.source_job_id::text,
    c.source_name,
    coalesce(j.document_type, 'other'),
    c.created_at,
    c.chunk_index,
    c.character_start,
    c.character_end,
    c.content,
    (1 - (c.embedding <=> p_query_embedding))::double precision
  from public.nova_document_chunks c
  join public.document_ocr_jobs j
    on j.id = c.source_job_id
   and j.workspace_id = c.workspace_id
   and j.created_by = c.created_by
   and j.status = 'completed'
   and j.extracted_data @> '{"knowledge_enabled":true}'::jsonb
  where p_query_embedding is not null
    and nullif(btrim(p_embedding_model), '') is not null
    and c.embedding_model = p_embedding_model
    and c.workspace_id = p_workspace_id
    and c.created_by = p_created_by
    and (1 - (c.embedding <=> p_query_embedding)) >= greatest(0, least(1, coalesce(p_match_threshold, 0.35)))
  order by c.embedding <=> p_query_embedding
  limit greatest(1, least(20, coalesce(p_match_count, 8)));
$function$;

revoke all on function public.nova_match_document_chunks(extensions.vector, text, text, uuid, double precision, integer) from public, anon, authenticated;
grant execute on function public.nova_match_document_chunks(extensions.vector, text, text, uuid, double precision, integer) to service_role;


create unique index if not exists nova_conversations_workspace_identity_idx
  on public.nova_conversations(id, workspace_id);

create unique index if not exists nova_messages_feedback_identity_idx
  on public.nova_messages(id, workspace_id, user_id);

create table if not exists public.nova_interaction_feedback (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  message_id uuid not null,
  feedback text not null check (feedback in ('positive','negative')),
  reason_code text check (reason_code is null or reason_code in ('incorrect','incomplete','unclear','not_relevant','other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (conversation_id, workspace_id)
    references public.nova_conversations(id, workspace_id) on delete cascade,
  foreign key (message_id, workspace_id, created_by)
    references public.nova_messages(id, workspace_id, user_id) on delete cascade,
  unique (workspace_id, created_by, message_id)
);

create index if not exists nova_interaction_feedback_recent_idx
  on public.nova_interaction_feedback(created_at desc, feedback);

alter table public.nova_interaction_feedback enable row level security;
revoke all on public.nova_interaction_feedback from public, anon, authenticated;
grant select, insert, update on public.nova_interaction_feedback to service_role;

create table if not exists public.nova_agent_workflows (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  workflow_type text not null check (char_length(workflow_type) between 1 and 80),
  status text not null check (status in ('ready','running','awaiting_approval','completed','failed','cancelled')),
  current_step integer not null default 0 check (current_step between 0 and 8),
  version integer not null default 1 check (version > 0),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 160),
  deadline_at timestamptz not null,
  checkpoint jsonb not null,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key),
  unique (id, workspace_id, created_by)
);

create index if not exists nova_agent_workflows_owner_recent_idx
  on public.nova_agent_workflows(workspace_id, created_by, updated_at desc);
create index if not exists nova_agent_workflows_recovery_idx
  on public.nova_agent_workflows(status, deadline_at)
  where status in ('ready','running','awaiting_approval');

create table if not exists public.nova_agent_workflow_events (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null,
  workspace_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  sequence integer not null check (sequence > 0),
  event_type text not null check (event_type in ('created','step_completed','approval_requested','approval_granted','approval_denied','resumed','failed','cancelled','completed')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (workflow_id, workspace_id, created_by)
    references public.nova_agent_workflows(id, workspace_id, created_by) on delete cascade,
  unique (workflow_id, sequence)
);

alter table public.nova_agent_workflows enable row level security;
alter table public.nova_agent_workflow_events enable row level security;
revoke all on public.nova_agent_workflows, public.nova_agent_workflow_events from public, anon, authenticated;
grant select, insert, update, delete on public.nova_agent_workflows to service_role;
grant select, insert on public.nova_agent_workflow_events to service_role;

create table if not exists public.nova_learning_candidates (
  id uuid primary key default gen_random_uuid(),
  workspace_id text,
  created_by uuid not null references auth.users(id) on delete restrict,
  scope text not null check (scope in ('personal','workspace','global_anonymized')),
  change_type text not null check (change_type in ('prompt','retrieval','routing','tool_contract','model_candidate')),
  status text not null default 'proposed' check (status in ('proposed','evaluated','approved','staged','released','rejected','rolled_back')),
  version integer not null default 1 check (version > 0),
  evidence_ids jsonb not null check (jsonb_typeof(evidence_ids) = 'array' and jsonb_array_length(evidence_ids) between 1 and 40),
  change_summary text not null default 'Retrieval candidate' check (char_length(change_summary) between 10 and 500),
  proposal jsonb not null default '{}'::jsonb check (jsonb_typeof(proposal) = 'object'),
  anonymized boolean not null default false,
  evaluation jsonb,
  release jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (scope = 'global_anonymized' and workspace_id is null and anonymized = true)
    or (scope <> 'global_anonymized' and workspace_id is not null and anonymized = false)
  )
);

create index if not exists nova_learning_candidates_status_idx
  on public.nova_learning_candidates(status, scope, updated_at desc);
create index if not exists nova_learning_candidates_workspace_idx
  on public.nova_learning_candidates(workspace_id, created_by, updated_at desc)
  where workspace_id is not null;

create table if not exists public.nova_learning_events (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.nova_learning_candidates(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('proposed','evaluated','approved','staged','released','rejected','rolled_back')),
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.nova_learning_candidates enable row level security;
alter table public.nova_learning_events enable row level security;
revoke all on public.nova_learning_candidates, public.nova_learning_events from public, anon, authenticated;
grant select, insert, update on public.nova_learning_candidates to service_role;
grant select, insert on public.nova_learning_events to service_role;


create or replace function public.nova_create_agent_workflow(
  p_workspace_id text,
  p_created_by uuid,
  p_workflow_type text,
  p_status text,
  p_current_step integer,
  p_idempotency_key text,
  p_deadline_at timestamptz,
  p_checkpoint jsonb
)
returns table(workflow_id uuid, version integer, workflow_status text)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_row public.nova_agent_workflows%rowtype;
begin
  if p_workspace_id is null or p_created_by is null
    or nullif(btrim(p_workflow_type), '') is null
    or p_status <> 'ready'
    or p_current_step <> 0
    or nullif(btrim(p_idempotency_key), '') is null
    or p_deadline_at <= now()
    or jsonb_typeof(p_checkpoint) <> 'object' then
    raise exception 'INVALID_WORKFLOW_CREATE';
  end if;

  insert into public.nova_agent_workflows(
    workspace_id, created_by, workflow_type, status, current_step,
    idempotency_key, deadline_at, checkpoint
  ) values (
    p_workspace_id, p_created_by, left(btrim(p_workflow_type), 80), p_status,
    p_current_step, left(btrim(p_idempotency_key), 160), p_deadline_at, p_checkpoint
  )
  on conflict (workspace_id, idempotency_key) do nothing
  returning * into v_row;

  if not found then
    select * into v_row from public.nova_agent_workflows
    where workspace_id = p_workspace_id and created_by = p_created_by
      and idempotency_key = p_idempotency_key;
    if not found then raise exception 'WORKFLOW_IDEMPOTENCY_CONFLICT'; end if;
    return query select v_row.id, v_row.version, v_row.status;
    return;
  end if;

  insert into public.nova_agent_workflow_events(
    workflow_id, workspace_id, created_by, sequence, event_type, payload
  ) values (v_row.id, v_row.workspace_id, v_row.created_by, 1, 'created',
    jsonb_build_object('workflowType', v_row.workflow_type, 'stepCount', jsonb_array_length(coalesce(p_checkpoint->'steps','[]'::jsonb))));

  return query select v_row.id, v_row.version, v_row.status;
end;
$function$;

create or replace function public.nova_transition_agent_workflow(
  p_workflow_id uuid,
  p_workspace_id text,
  p_created_by uuid,
  p_expected_version integer,
  p_status text,
  p_current_step integer,
  p_deadline_at timestamptz,
  p_checkpoint jsonb,
  p_event_type text,
  p_payload jsonb default '{}'::jsonb
)
returns table(workflow_id uuid, version integer, workflow_status text, current_step integer)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_row public.nova_agent_workflows%rowtype;
begin
  if p_status not in ('ready','running','awaiting_approval','completed','failed','cancelled')
    or p_current_step < 0 or p_current_step > 8
    or p_event_type not in ('step_completed','approval_requested','approval_granted','approval_denied','resumed','failed','cancelled','completed')
    or jsonb_typeof(p_checkpoint) <> 'object' then
    raise exception 'INVALID_WORKFLOW_TRANSITION';
  end if;

  update public.nova_agent_workflows
  set status = p_status,
      current_step = p_current_step,
      deadline_at = p_deadline_at,
      checkpoint = p_checkpoint,
      last_error_code = nullif(left(coalesce(p_checkpoint->>'failure',''), 80), ''),
      version = version + 1,
      updated_at = now()
  where id = p_workflow_id
    and workspace_id = p_workspace_id
    and created_by = p_created_by
    and version = p_expected_version
    and (deadline_at > now() or p_status in ('failed','cancelled'))
  returning * into v_row;

  if not found then
    raise exception 'WORKFLOW_VERSION_CONFLICT_OR_EXPIRED';
  end if;

  insert into public.nova_agent_workflow_events(
    workflow_id, workspace_id, created_by, sequence, event_type, payload
  ) values (
    v_row.id, v_row.workspace_id, v_row.created_by, v_row.version,
    p_event_type, coalesce(p_payload, '{}'::jsonb)
  );

  return query select v_row.id, v_row.version, v_row.status, v_row.current_step;
end;
$function$;

revoke all on function public.nova_create_agent_workflow(text, uuid, text, text, integer, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.nova_transition_agent_workflow(uuid, text, uuid, integer, text, integer, timestamptz, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.nova_create_agent_workflow(text, uuid, text, text, integer, text, timestamptz, jsonb) to service_role;
grant execute on function public.nova_transition_agent_workflow(uuid, text, uuid, integer, text, integer, timestamptz, jsonb, text, jsonb) to service_role;


create or replace function public.nova_review_learning_candidate(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_decision text
)
returns table(candidate_id uuid, candidate_status text, candidate_version integer, candidate_scope text, candidate_change_type text)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_candidate public.nova_learning_candidates%rowtype;
  v_status text;
  v_release jsonb;
begin
  if p_decision not in ('approve','reject') or p_actor_id is null then
    raise exception 'INVALID_LEARNING_REVIEW';
  end if;

  select * into v_candidate
  from public.nova_learning_candidates
  where id = p_candidate_id
    and scope = 'global_anonymized'
    and workspace_id is null
    and anonymized = true
  for update;

  if not found then raise exception 'LEARNING_CANDIDATE_NOT_FOUND'; end if;
  if v_candidate.status <> 'evaluated' then raise exception 'LEARNING_CANDIDATE_NOT_EVALUATED'; end if;
  if p_decision = 'approve' and coalesce((v_candidate.evaluation->>'passed')::boolean, false) is not true then
    raise exception 'LEARNING_EVALUATION_NOT_PASSED';
  end if;

  v_status := case when p_decision = 'approve' then 'approved' else 'rejected' end;
  v_release := coalesce(v_candidate.release, '{}'::jsonb) || case
    when p_decision = 'approve' then jsonb_build_object('approvedBy', p_actor_id, 'approvedAt', now(), 'staged', false)
    else jsonb_build_object('rejectedBy', p_actor_id, 'rejectedAt', now())
  end;

  update public.nova_learning_candidates
  set status = v_status, release = v_release, version = version + 1, updated_at = now()
  where id = v_candidate.id
  returning * into v_candidate;

  insert into public.nova_learning_events(candidate_id, actor_id, event_type, evidence)
  values (v_candidate.id, p_actor_id, v_status, jsonb_build_object('version', v_candidate.version, 'evaluationPassed', coalesce((v_candidate.evaluation->>'passed')::boolean, false)));

  return query select v_candidate.id, v_candidate.status, v_candidate.version, v_candidate.scope, v_candidate.change_type;
end;
$function$;

revoke all on function public.nova_review_learning_candidate(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.nova_review_learning_candidate(uuid, uuid, text) to service_role;


create table if not exists public.nova_learning_evidence (
  id uuid primary key default gen_random_uuid(),
  signal_type text not null check (signal_type = 'interaction_feedback'),
  feedback text not null check (feedback in ('positive','negative')),
  reason_code text not null default 'none' check (reason_code in ('none','incorrect','incomplete','unclear','not_relevant','other')),
  sample_count integer not null check (sample_count >= 5),
  window_start timestamptz not null,
  window_end timestamptz not null check (window_end > window_start),
  created_at timestamptz not null default now(),
  unique (signal_type, feedback, reason_code, window_start, window_end)
);

create table if not exists public.nova_learning_runtime_config (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null unique references public.nova_learning_candidates(id) on delete restrict,
  version integer not null unique check (version > 0),
  config jsonb not null check (jsonb_typeof(config) = 'object'),
  rollout_percent integer not null default 10 check (rollout_percent between 0 and 100),
  status text not null check (status in ('staged','active','rolled_back')),
  previous_version_id uuid references public.nova_learning_runtime_config(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nova_learning_runtime_config_selection_idx
  on public.nova_learning_runtime_config(status, version desc);
create unique index if not exists nova_learning_single_staged_config_idx
  on public.nova_learning_runtime_config(status) where status = 'staged';
alter table public.nova_learning_evidence enable row level security;
alter table public.nova_learning_runtime_config enable row level security;
revoke all on public.nova_learning_evidence, public.nova_learning_runtime_config from public, anon, authenticated;
grant select, insert, update on public.nova_learning_evidence to service_role;
grant select, insert, update on public.nova_learning_runtime_config to service_role;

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
    and coalesce((p_evaluation->>'adversarialPassed')::boolean, false)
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

create or replace function public.nova_stage_learning_candidate(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_rollout_percent integer default 10
)
returns table(candidate_id uuid, config_id uuid, config_version integer, rollout_percent integer)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_candidate public.nova_learning_candidates%rowtype;
  v_config_id uuid;
  v_version integer;
  v_previous uuid;
begin
  if p_actor_id is null or p_rollout_percent not between 1 and 100 then raise exception 'INVALID_LEARNING_STAGE'; end if;
  if exists (select 1 from public.nova_learning_runtime_config where status = 'staged') then raise exception 'ANOTHER_LEARNING_CANDIDATE_IS_STAGED'; end if;
  select * into v_candidate from public.nova_learning_candidates
  where id = p_candidate_id and scope = 'global_anonymized' and workspace_id is null
    and anonymized = true and status = 'approved' and change_type = 'retrieval'
    and coalesce((evaluation->>'passed')::boolean, false) = true
  for update;
  if not found then raise exception 'LEARNING_CANDIDATE_NOT_APPROVED'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.nova_learning_runtime_config;
  select id into v_previous from public.nova_learning_runtime_config where status = 'active' order by version desc limit 1;
  insert into public.nova_learning_runtime_config(candidate_id, version, config, rollout_percent, status, previous_version_id)
  values (v_candidate.id, v_version, v_candidate.proposal, p_rollout_percent, case when p_rollout_percent = 100 then 'active' else 'staged' end, v_previous)
  returning id into v_config_id;
  update public.nova_learning_candidates
  set status = case when p_rollout_percent = 100 then 'released' else 'staged' end,
      release = coalesce(release, '{}'::jsonb) || jsonb_build_object('deploymentId', v_config_id, 'staged', true, 'stagedAt', now(), 'rolloutPercent', p_rollout_percent),
      version = version + 1, updated_at = now()
  where id = v_candidate.id returning * into v_candidate;
  insert into public.nova_learning_events(candidate_id, actor_id, event_type, evidence)
  values (v_candidate.id, p_actor_id, case when p_rollout_percent = 100 then 'released' else 'staged' end, jsonb_build_object('configId', v_config_id, 'rolloutPercent', p_rollout_percent, 'version', v_candidate.version));
  return query select v_candidate.id, v_config_id, v_version, p_rollout_percent;
end;
$function$;

create or replace function public.nova_set_learning_rollout(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_rollout_percent integer
)
returns table(candidate_id uuid, config_id uuid, config_version integer, rollout_percent integer, config_status text)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_candidate public.nova_learning_candidates%rowtype;
  v_config public.nova_learning_runtime_config%rowtype;
  v_status text;
begin
  if p_actor_id is null or p_rollout_percent not in (10,25,50,100) then raise exception 'INVALID_LEARNING_ROLLOUT'; end if;
  select * into v_candidate from public.nova_learning_candidates where id = p_candidate_id and status = 'staged' and scope = 'global_anonymized' and workspace_id is null and anonymized = true for update;
  if not found then raise exception 'LEARNING_CANDIDATE_NOT_STAGED'; end if;
  select * into v_config from public.nova_learning_runtime_config as runtime_config where runtime_config.candidate_id = p_candidate_id and runtime_config.status = 'staged' for update;
  if not found then raise exception 'LEARNING_RUNTIME_CONFIG_NOT_FOUND'; end if;
  v_status := case when p_rollout_percent = 100 then 'active' else 'staged' end;
  update public.nova_learning_runtime_config set rollout_percent = p_rollout_percent, status = v_status, updated_at = now()
  where id = v_config.id returning * into v_config;
  update public.nova_learning_candidates
  set status = case when p_rollout_percent = 100 then 'released' else 'staged' end,
      release = coalesce(release, '{}'::jsonb) || jsonb_build_object('rolloutPercent', p_rollout_percent, 'rolloutUpdatedAt', now()),
      version = version + 1, updated_at = now()
  where id = v_candidate.id returning * into v_candidate;
  insert into public.nova_learning_events(candidate_id, actor_id, event_type, evidence)
  values (v_candidate.id, p_actor_id, case when p_rollout_percent = 100 then 'released' else 'staged' end, jsonb_build_object('configId', v_config.id, 'rolloutPercent', p_rollout_percent, 'version', v_candidate.version));
  return query select v_candidate.id, v_config.id, v_config.version, v_config.rollout_percent, v_config.status;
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
begin
  v_reason := left(btrim(coalesce(p_reason, '')), 240);
  if p_actor_id is null or length(v_reason) < 8 then raise exception 'INVALID_ROLLBACK_REASON'; end if;
  select * into v_candidate from public.nova_learning_candidates
  where id = p_candidate_id and status in ('staged','released')
    and scope = 'global_anonymized' and workspace_id is null and anonymized = true
  for update;
  if not found then raise exception 'LEARNING_CANDIDATE_NOT_ROLLBACKABLE'; end if;
  select * into v_config from public.nova_learning_runtime_config as runtime_config where runtime_config.candidate_id = p_candidate_id for update;
  if not found then raise exception 'LEARNING_RUNTIME_CONFIG_NOT_FOUND'; end if;
  select version into v_restored from public.nova_learning_runtime_config where id = v_config.previous_version_id;
  update public.nova_learning_runtime_config set status = 'rolled_back', rollout_percent = 0, updated_at = now() where id = v_config.id;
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

revoke all on function public.nova_evaluate_learning_candidate(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.nova_stage_learning_candidate(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.nova_set_learning_rollout(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.nova_rollback_learning_candidate(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.nova_evaluate_learning_candidate(uuid, uuid, jsonb) to service_role;
grant execute on function public.nova_stage_learning_candidate(uuid, uuid, integer) to service_role;
grant execute on function public.nova_set_learning_rollout(uuid, uuid, integer) to service_role;
grant execute on function public.nova_rollback_learning_candidate(uuid, uuid, text) to service_role;


create or replace function public.nova_create_learning_candidate(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_evidence_ids jsonb,
  p_change_summary text,
  p_proposal jsonb
)
returns table(candidate_id uuid, candidate_status text, candidate_version integer, evidence_count integer)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_summary text;
  v_count integer;
  v_chunk_size integer;
  v_overlap integer;
  v_top_k integer;
  v_threshold double precision;
  v_has_negative boolean;
begin
  v_summary := left(btrim(coalesce(p_change_summary, '')), 500);
  if p_candidate_id is null or p_actor_id is null or length(v_summary) < 10
    or jsonb_typeof(p_evidence_ids) is distinct from 'array'
    or jsonb_array_length(p_evidence_ids) < 1 or jsonb_array_length(p_evidence_ids) > 40
    or jsonb_typeof(p_proposal) is distinct from 'object' then
    raise exception 'INVALID_LEARNING_PROPOSAL';
  end if;

  v_chunk_size := (p_proposal->>'chunkSize')::integer;
  v_overlap := (p_proposal->>'overlap')::integer;
  v_top_k := (p_proposal->>'topK')::integer;
  v_threshold := (p_proposal->>'threshold')::double precision;
  if v_chunk_size not between 400 and 1200 or v_overlap < 0 or v_overlap >= v_chunk_size
    or v_top_k not between 1 and 10 or v_threshold not between 0.2 and 0.8 then
    raise exception 'INVALID_RETRIEVAL_CANDIDATE_CONFIG';
  end if;

  select count(*), coalesce(bool_or(e.feedback = 'negative'), false) into v_count, v_has_negative
  from public.nova_learning_evidence e
  where e.id in (select value::uuid from jsonb_array_elements_text(p_evidence_ids))
    and e.sample_count >= 5;
  if v_count <> jsonb_array_length(p_evidence_ids) or not v_has_negative then raise exception 'VERIFIED_ANONYMIZED_EVIDENCE_REQUIRED'; end if;

  insert into public.nova_learning_candidates(
    id, created_by, scope, workspace_id, change_type, status, version,
    evidence_ids, change_summary, proposal, anonymized
  ) values (
    p_candidate_id, p_actor_id, 'global_anonymized', null, 'retrieval', 'proposed', 1,
    p_evidence_ids, v_summary, p_proposal, true
  );

  insert into public.nova_learning_events(candidate_id, actor_id, event_type, evidence)
  values (p_candidate_id, p_actor_id, 'proposed', jsonb_build_object('evidenceCount', v_count, 'changeType', 'retrieval'));

  return query select p_candidate_id, 'proposed'::text, 1, v_count;
end;
$function$;

revoke all on function public.nova_create_learning_candidate(uuid, uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.nova_create_learning_candidate(uuid, uuid, jsonb, text, jsonb) to service_role;

commit;
