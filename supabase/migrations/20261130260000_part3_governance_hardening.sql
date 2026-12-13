-- Part 3 governance hardening: append-only audit evidence, protected statutory documents,
-- legal holds, and a structured Main Workspace integration credential/health registry.
begin;

alter table public.workspace_documents
  add column if not exists legal_hold boolean not null default false,
  add column if not exists legal_hold_reason text,
  add column if not exists legal_hold_set_by uuid references auth.users(id) on delete set null,
  add column if not exists legal_hold_set_at timestamptz;

alter table public.workspace_documents
  drop constraint if exists workspace_documents_legal_hold_reason_check;
alter table public.workspace_documents
  add constraint workspace_documents_legal_hold_reason_check
  check (
    (legal_hold = false and legal_hold_reason is null)
    or
    (legal_hold = true and legal_hold_reason is not null
      and length(btrim(legal_hold_reason)) between 3 and 500
      and legal_hold_set_at is not null)
  );

alter table public.workspace_integrations
  add column if not exists granted_scopes text[] not null default '{}'::text[],
  add column if not exists credential_secret_name text,
  add column if not exists credential_expires_at timestamptz,
  add column if not exists last_success_at timestamptz,
  add column if not exists last_error_at timestamptz,
  add column if not exists health_status text not null default 'unknown';

alter table public.workspace_integrations
  drop constraint if exists workspace_integrations_health_status_check;
alter table public.workspace_integrations
  add constraint workspace_integrations_health_status_check
  check (health_status in ('unknown','healthy','degraded','failing'));

alter table public.workspace_integrations
  drop constraint if exists workspace_integrations_credential_secret_name_check;
alter table public.workspace_integrations
  add constraint workspace_integrations_credential_secret_name_check
  check (
    credential_secret_name is null
    or credential_secret_name ~ '^plivex_[a-z0-9_-]{3,80}$'
  );

create index if not exists workspace_integrations_health_idx
  on public.workspace_integrations(workspace_id, health_status, provider_key);

-- A normal application/service-role request may append evidence but cannot rewrite or erase it.
create or replace function public.prevent_main_workspace_audit_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $function$
begin
  raise exception 'AUDIT_LOG_APPEND_ONLY' using errcode = '42501';
end;
$function$;

drop trigger if exists workspace_audit_events_append_only on public.workspace_audit_events;
create trigger workspace_audit_events_append_only
before update or delete on public.workspace_audit_events
for each row execute function public.prevent_main_workspace_audit_mutation();

revoke truncate on table public.workspace_audit_events from public, anon, authenticated, service_role;
revoke all on function public.prevent_main_workspace_audit_mutation() from public, anon, authenticated, service_role;

-- Hard deletion is denied while a document is on legal hold or within its retention window.
-- Tax, invoice and purchase source documents must have an explicit retention date before deletion.
create or replace function public.guard_main_workspace_document_delete()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $function$
begin
  if old.legal_hold then
    raise exception 'DOCUMENT_LEGAL_HOLD_ACTIVE' using errcode = '42501';
  end if;

  if old.retention_until is not null and old.retention_until >= current_date then
    raise exception 'DOCUMENT_RETENTION_ACTIVE' using errcode = '42501';
  end if;

  if old.category in ('tax','invoice','purchase') and old.retention_until is null then
    raise exception 'DOCUMENT_RETENTION_REQUIRED' using errcode = '23514';
  end if;

  return old;
end;
$function$;

drop trigger if exists workspace_documents_delete_guard on public.workspace_documents;
create trigger workspace_documents_delete_guard
before delete on public.workspace_documents
for each row execute function public.guard_main_workspace_document_delete();

revoke all on function public.guard_main_workspace_document_delete() from public, anon, authenticated, service_role;

-- Legal holds are changed only through this narrowly-scoped server-side operation.
create or replace function public.main_workspace_set_document_legal_hold(
  p_workspace_id text,
  p_document_id uuid,
  p_user_id uuid,
  p_legal_hold boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_document public.workspace_documents%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')), '');
begin
  if p_workspace_id is null or p_document_id is null or p_user_id is null or p_legal_hold is null then
    return jsonb_build_object('ok',false,'error','INVALID_LEGAL_HOLD_REQUEST');
  end if;

  if not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = p_workspace_id
      and m.user_id = p_user_id
      and m.status = 'active'
      and m.role in ('admin','manager')
  ) then
    return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
  end if;

  if p_legal_hold and (v_reason is null or length(v_reason) < 3 or length(v_reason) > 500) then
    return jsonb_build_object('ok',false,'error','LEGAL_HOLD_REASON_REQUIRED');
  end if;

  update public.workspace_documents d
  set legal_hold = p_legal_hold,
      legal_hold_reason = case when p_legal_hold then v_reason else null end,
      legal_hold_set_by = case when p_legal_hold then p_user_id else null end,
      legal_hold_set_at = case when p_legal_hold then now() else null end,
      updated_at = now()
  where d.workspace_id = p_workspace_id and d.id = p_document_id
  returning d.* into v_document;

  if not found then
    return jsonb_build_object('ok',false,'error','DOCUMENT_NOT_FOUND');
  end if;

  insert into public.workspace_audit_events(
    workspace_id, actor_id, action, entity_type, entity_id, correlation_id, outcome, metadata
  ) values (
    p_workspace_id, p_user_id,
    case when p_legal_hold then 'document.legal_hold_enabled' else 'document.legal_hold_released' end,
    'workspace_document', p_document_id::text, gen_random_uuid(), 'success',
    jsonb_build_object('reason',case when p_legal_hold then v_reason else null end)
  );

  return jsonb_build_object('ok',true,'document_id',v_document.id,'legal_hold',v_document.legal_hold);
end;
$function$;

revoke all on function public.main_workspace_set_document_legal_hold(text,uuid,uuid,boolean,text)
  from public, anon, authenticated;
grant execute on function public.main_workspace_set_document_legal_hold(text,uuid,uuid,boolean,text)
  to service_role;

commit;
