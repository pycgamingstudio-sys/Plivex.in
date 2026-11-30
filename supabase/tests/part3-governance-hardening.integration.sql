begin;
do $$
declare
  v_user uuid := '00000000-0000-4000-8000-000000000982';
  v_workspace text := 'part3-governance-test';
  v_protected uuid;
  v_held uuid;
  v_general uuid;
  v_result jsonb;
  v_blocked boolean := false;
begin
  insert into auth.users(id,aud,role,email,created_at,updated_at)
  values (v_user,'authenticated','authenticated','part3-governance@example.test',now(),now())
  on conflict (id) do nothing;

  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
  values (v_workspace,'IN','en-IN','INR',v_user)
  on conflict (workspace_id) do nothing;

  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
  values (v_workspace||':'||v_user::text,v_workspace,v_user,v_user,'part3-governance@example.test','Part 3 Test Owner','admin','active')
  on conflict (membership_key) do nothing;

  insert into public.workspace_documents(
    workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,retention_until,created_by
  ) values (
    v_workspace,v_workspace||'/protected/tax.pdf','protected-tax.pdf','application/pdf',8,repeat('d',64),'tax',current_date+30,v_user
  ) returning id into v_protected;

  insert into public.workspace_documents(
    workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,retention_until,created_by
  ) values (
    v_workspace,v_workspace||'/held/contract.pdf','held-contract.pdf','application/pdf',8,repeat('e',64),'contract',current_date-1,v_user
  ) returning id into v_held;

  insert into public.workspace_documents(
    workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,retention_until,created_by
  ) values (
    v_workspace,v_workspace||'/general/note.pdf','general-note.pdf','application/pdf',8,repeat('f',64),'general',null,v_user
  ) returning id into v_general;

  v_result := public.main_workspace_set_document_legal_hold(v_workspace,v_held,v_user,true,'Preserve pending contract dispute');
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Authorized legal hold could not be enabled: %',v_result;
  end if;

  begin
    delete from public.workspace_documents where workspace_id=v_workspace and id=v_protected;
  exception when insufficient_privilege then
    v_blocked := sqlerrm = 'DOCUMENT_RETENTION_ACTIVE';
  end;
  if not v_blocked then raise exception 'Document inside retention window was deletable'; end if;

  v_blocked := false;
  begin
    delete from public.workspace_documents where workspace_id=v_workspace and id=v_held;
  exception when insufficient_privilege then
    v_blocked := sqlerrm = 'DOCUMENT_LEGAL_HOLD_ACTIVE';
  end;
  if not v_blocked then raise exception 'Document under legal hold was deletable'; end if;

  delete from public.workspace_documents where workspace_id=v_workspace and id=v_general;
  if exists(select 1 from public.workspace_documents where id=v_general) then
    raise exception 'Unprotected general document could not be deleted';
  end if;

  v_blocked := false;
  begin
    update public.workspace_audit_events set action='tampered'
    where workspace_id=v_workspace and action='document.legal_hold_enabled';
  exception when insufficient_privilege then
    v_blocked := sqlerrm = 'AUDIT_LOG_APPEND_ONLY';
  end;
  if not v_blocked then raise exception 'Audit log update was not blocked'; end if;

  v_blocked := false;
  begin
    delete from public.workspace_audit_events
    where workspace_id=v_workspace and action='document.legal_hold_enabled';
  exception when insufficient_privilege then
    v_blocked := sqlerrm = 'AUDIT_LOG_APPEND_ONLY';
  end;
  if not v_blocked then raise exception 'Audit log deletion was not blocked'; end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='workspace_integrations' and column_name='granted_scopes'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='workspace_integrations' and column_name='credential_secret_name'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='workspace_integrations' and column_name='health_status'
  ) then
    raise exception 'Integration registry is missing scoped credential or health metadata';
  end if;

  if has_function_privilege('authenticated','public.main_workspace_set_document_legal_hold(text,uuid,uuid,boolean,text)','EXECUTE')
    or not has_function_privilege('service_role','public.main_workspace_set_document_legal_hold(text,uuid,uuid,boolean,text)','EXECUTE') then
    raise exception 'Legal hold RPC privilege boundary is not server-only';
  end if;
end $$;
select 'PASS: legal holds and retention block protected document deletion, audit events are append-only, and integration credential/health metadata is present';
rollback;
