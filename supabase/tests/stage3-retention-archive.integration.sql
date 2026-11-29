begin;
do $$
declare
  v_user uuid := '00000000-0000-4000-8000-000000000981';
  v_workspace text := 'stage3-retention-archive-test';
  v_archived integer;
  v_second_run integer;
begin
  insert into auth.users(id,aud,role,email,created_at,updated_at)
  values (v_user,'authenticated','authenticated','stage3-retention@example.test',now(),now())
  on conflict (id) do nothing;

  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
  values (v_workspace,'IN','en-IN','INR',v_user)
  on conflict (workspace_id) do nothing;

  insert into public.workspace_documents(
    workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,retention_until,created_by
  ) values
    (v_workspace,v_workspace||'/expired/report.pdf','expired-report.pdf','application/pdf',8,repeat('a',64),'tax',current_date-1,v_user),
    (v_workspace,v_workspace||'/future/report.pdf','future-report.pdf','application/pdf',8,repeat('b',64),'tax',current_date+30,v_user),
    (v_workspace,v_workspace||'/today/report.pdf','today-report.pdf','application/pdf',8,repeat('c',64),'tax',current_date,v_user);

  v_archived := public.archive_expired_main_workspace_documents(10);
  if v_archived <> 1 then
    raise exception 'Expected exactly one expired document to be archived, got %',v_archived;
  end if;

  if not exists (
    select 1 from public.workspace_documents
    where workspace_id=v_workspace and file_name='expired-report.pdf' and archived_at is not null
  ) then
    raise exception 'Expired document was not archived';
  end if;
  if not exists (
    select 1 from public.workspace_documents
    where workspace_id=v_workspace and file_name='future-report.pdf' and archived_at is null
  ) then
    raise exception 'Future-retention document was archived early';
  end if;
  if not exists (
    select 1 from public.workspace_documents
    where workspace_id=v_workspace and file_name='today-report.pdf' and archived_at is null
  ) then
    raise exception 'Same-day retention boundary must remain active until the next database date';
  end if;
  if not exists (
    select 1 from public.workspace_documents
    where workspace_id=v_workspace and file_name='expired-report.pdf'
      and storage_path=v_workspace||'/expired/report.pdf'
  ) then
    raise exception 'Metadata-only archival changed the original storage path';
  end if;
  v_second_run := public.archive_expired_main_workspace_documents(10);
  if v_second_run <> 0 then
    raise exception 'Retention archive is not idempotent; second run archived % rows',v_second_run;
  end if;
  if (select count(*) from public.workspace_audit_events
      where workspace_id=v_workspace and action='document.retention_archived'
        and entity_type='workspace_document') <> 1 then
    raise exception 'Retention archive produced duplicate audit events on replay';
  end if;
  if not exists (
    select 1 from public.workspace_audit_events
    where workspace_id=v_workspace and action='document.retention_archived'
      and entity_type='workspace_document'
      and metadata->>'storage_preserved'='true'
      and metadata->>'archive_mode'='metadata_only'
  ) then
    raise exception 'Retention archival audit event missing';
  end if;
  if not exists (select 1 from cron.job where jobname='plivex-document-retention-archive' and schedule='20 3 * * *') then
    raise exception 'Document retention archive schedule missing';
  end if;
  if has_function_privilege('anon','public.archive_expired_main_workspace_documents(integer)','EXECUTE')
    or has_function_privilege('authenticated','public.archive_expired_main_workspace_documents(integer)','EXECUTE')
    or not has_function_privilege('service_role','public.archive_expired_main_workspace_documents(integer)','EXECUTE') then
    raise exception 'Document retention worker privileges are not least-privilege';
  end if;
end $$;
select 'PASS: expired documents archive once, same-day/future dates remain active, storage metadata is preserved, and audit/cron/security contracts hold';
rollback;
