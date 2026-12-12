begin;

do $$
declare
  audit_owner uuid := '12100000-0000-4000-8000-000000000001';
  staff_id uuid := '12100000-0000-4000-8000-000000000002';
  own text := 'audit-test-first';
  other text := 'audit-test-second';
  page_end public.workspace_audit_events;
begin
  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,aud,role,email) values
    (audit_owner,'authenticated','authenticated','audit-owner@example.test'),
    (staff_id,'authenticated','authenticated','audit-staff@example.test');
  perform set_config('session_replication_role','origin',true);
  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,workspace_type,created_by)
  values (own,'IN','en-IN','INR','business',audit_owner),(other,'US','en-US','USD','business',staff_id);
  insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
  values (audit_owner,'audit-owner@example.test',own,'pro','pro','active',now()-interval '1 day',now()+interval '1 day');
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,name,email,role,status,scope_mode)
  values (own||':'||audit_owner,own,audit_owner,audit_owner,'Owner','audit-owner@example.test','admin','active','all'),
         (own||':'||staff_id,own,staff_id,audit_owner,'Staff','audit-staff@example.test','employee','active','all');
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,occurred_at)
  select own,audit_owner,'fixture.'||n,'audit',now() from generate_series(1,51) n;

  if has_function_privilege('anon','public.main_workspace_read_audit(text,timestamptz,uuid)','execute')
    or has_table_privilege('authenticated','public.workspace_audit_events','select') then
    raise exception 'Direct or anonymous audit access is enabled';
  end if;
  perform set_config('request.jwt.claim.sub',audit_owner::text,true);
  if (select count(*) from public.main_workspace_read_audit(own))<>50 then raise exception 'Audit limit failed'; end if;
  select * into page_end from public.main_workspace_read_audit(own) offset 49;
  if (select count(*) from public.main_workspace_read_audit(own,page_end.occurred_at,page_end.id))<>1 then
    raise exception 'Audit cursor skipped or duplicated records';
  end if;
  begin
    perform public.main_workspace_read_audit(other);
    raise exception 'Cross-workspace audit succeeded';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',staff_id::text,true);
  begin
    perform public.main_workspace_read_audit(own);
    raise exception 'Employee audit succeeded';
  exception when insufficient_privilege then null;
  end;
  update public.workspace_members set scope_mode='restricted' where workspace_id=own and user_id=audit_owner;
  perform set_config('request.jwt.claim.sub',audit_owner::text,true);
  begin
    perform public.main_workspace_read_audit(own);
    raise exception 'Restricted auditor read full workspace';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
