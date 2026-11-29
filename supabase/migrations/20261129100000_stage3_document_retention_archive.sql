-- Stage 3 document retention lifecycle: archive expired metadata without deleting customer files.
begin;

alter table public.workspace_documents
  add column if not exists archived_at timestamptz;

create index if not exists workspace_documents_retention_due_idx
  on public.workspace_documents(retention_until, id)
  where retention_until is not null and archived_at is null;

create or replace function public.archive_expired_main_workspace_documents(p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_archived integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'invalid document retention batch size';
  end if;

  with candidates as (
    select id
    from public.workspace_documents
    where retention_until < current_date
      and archived_at is null
    order by retention_until, id
    limit p_limit
    for update skip locked
  ),
  archived as (
    update public.workspace_documents d
    set archived_at = now(), updated_at = now()
    from candidates c
    where d.id = c.id
    returning d.workspace_id, d.id, d.retention_until
  ),
  audited as (
    insert into public.workspace_audit_events(
      workspace_id, actor_id, action, entity_type, entity_id, correlation_id, outcome, metadata
    )
    select
      a.workspace_id, null, 'document.retention_archived', 'workspace_document', a.id::text,
      gen_random_uuid(), 'success',
      jsonb_build_object('retention_until', a.retention_until, 'storage_preserved', true, 'archive_mode', 'metadata_only')
    from archived a
    returning id
  )
  select count(*)::integer into v_archived from audited;

  return v_archived;
end;
$function$;

revoke all on function public.archive_expired_main_workspace_documents(integer) from public, anon, authenticated;
grant execute on function public.archive_expired_main_workspace_documents(integer) to service_role;

select cron.schedule(
  'plivex-document-retention-archive',
  '20 3 * * *',
  'select public.archive_expired_main_workspace_documents(500);'
);

commit;
