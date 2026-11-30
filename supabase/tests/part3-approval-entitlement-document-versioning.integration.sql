begin;
do $$
declare
 v_user uuid:='00000000-0000-4000-8000-000000000984';
 v_workspace text:='part3-approval-v2-test';
 v_result jsonb;
 v_policy uuid;
 v_request uuid;
 v_hash text;
 v_used jsonb;
begin
 insert into auth.users(id,aud,role,email,created_at,updated_at)
 values(v_user,'authenticated','authenticated','part3-approval-v2@example.test',now(),now()) on conflict(id) do nothing;
 insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
 values(v_workspace,'IN','en-IN','INR',v_user) on conflict(workspace_id) do nothing;
 insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values(v_workspace||':'||v_user::text,v_workspace,v_user,v_user,'part3-approval-v2@example.test','Part 3 Approval Owner','admin','active')
 on conflict(membership_key) do nothing;

 v_result:=public.main_workspace_set_approval_policy_v2(
  v_workspace,v_user,'expense.create',true,100,'INR',
  '[{"mode":"all","roles":["manager","accountant"]},{"mode":"any","roles":["admin"]}]'::jsonb,
  '{"entity_types":["expense"],"risk_levels":["high"]}'::jsonb,48,12,'admin'
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Policy save failed: %',v_result; end if;
 v_policy:=(v_result->>'policy_id')::uuid;

 v_result:=public.main_workspace_request_approval_v2(
  v_workspace,v_user,'expense.create','expense',null,500,'INR',
  '{"vendor":"Test vendor","amount":500,"currency_code":"INR","category":"travel"}'::jsonb,
  '{"document_type":"expense","risk_level":"high"}'::jsonb
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Approval request failed: %',v_result; end if;
 v_request:=(v_result->>'request_id')::uuid;
 v_hash:=v_result->>'snapshot_hash';
 if v_hash !~ '^[a-f0-9]{64}$' then raise exception 'Snapshot hash missing'; end if;
 if (select count(*) from public.workspace_approval_group_steps where request_id=v_request)<>3 then
  raise exception 'Parallel approval steps were not created';
 end if;
 if (select expires_at from public.workspace_approval_requests where id=v_request)<=now() then raise exception 'Expiry not set'; end if;

 update public.workspace_approval_requests set amount=501 where id=v_request;
 if (select status from public.workspace_approval_requests where id=v_request)<>'stale' then raise exception 'Material snapshot edit did not stale approval'; end if;
 if exists(select 1 from public.workspace_approval_group_steps where request_id=v_request and status='pending') then
  raise exception 'Stale approval steps were not invalidated';
 end if;

 if not exists(select 1 from public.workspace_permission_catalog where permission_key='workspace.administer')
  or not exists(select 1 from public.workspace_permission_catalog where permission_key='invoice.refund')
  or not exists(select 1 from public.workspace_permission_catalog where permission_key='document.delete') then
  raise exception 'Fine-grained permission catalogue is incomplete';
 end if;
 if public.main_workspace_user_has_permission(v_workspace,v_user,'workspace.administer') is not true
  or public.main_workspace_user_has_permission(v_workspace,v_user,'tax.activate') is not true then
  raise exception 'Admin default permission mapping is incorrect';
 end if;

 insert into public.workspace_entitlement_definitions(feature_key,description,metered)
 values('part3.test.usage','Test usage counter',true) on conflict(feature_key) do nothing;
 v_used:=public.main_workspace_consume_usage(v_workspace,'part3.test.usage',3,now()-interval '1 day',now()+interval '1 day',5);
 if coalesce((v_used->>'ok')::boolean,false) is not true or (v_used->>'used_units')::bigint<>3 then raise exception 'Atomic usage counter first consume failed: %',v_used; end if;
 v_used:=public.main_workspace_consume_usage(v_workspace,'part3.test.usage',3,now()-interval '1 day',now()+interval '1 day',5);
 if coalesce((v_used->>'ok')::boolean,true) is not false or v_used->>'reason'<>'usage_limit_exceeded' then raise exception 'Usage limit was not enforced: %',v_used; end if;

 if has_function_privilege('authenticated','public.main_workspace_request_approval_v2(text,uuid,text,text,text,numeric,text,jsonb,jsonb)','EXECUTE')
  or not has_function_privilege('service_role','public.main_workspace_request_approval_v2(text,uuid,text,text,text,numeric,text,jsonb,jsonb)','EXECUTE') then
  raise exception 'Approval request v2 must remain server-only';
 end if;
 if has_table_privilege('authenticated','public.workspace_usage_counters','SELECT')
  or not has_table_privilege('service_role','public.workspace_usage_counters','SELECT') then
  raise exception 'Usage counters must be server-only';
 end if;
end $$;
select 'PASS: granular permissions, parallel approvals, snapshot invalidation, expiry metadata and atomic usage limits';
rollback;
