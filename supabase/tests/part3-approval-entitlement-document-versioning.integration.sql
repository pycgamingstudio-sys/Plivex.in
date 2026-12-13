begin;
do $$
declare
 v_user uuid:='00000000-0000-4000-8000-000000000984';
 v_workspace text:='part3-approval-v2-test';
 v_result jsonb;
 v_policy uuid;
 v_request uuid;
 v_request2 uuid;
 v_hash text;
 v_used jsonb;
 v_member2 uuid:='00000000-0000-4000-8000-000000000985';
 v_member_id uuid;
 v_grant jsonb;
 v_doc1 uuid;
 v_doc2 uuid;
 v_paddle_workspace text:='part3-paddle-workspace';
 v_subscription uuid;
 v_event_result jsonb;
 v_event_at timestamptz:=now();
 v_blocked boolean:=false;
 v_country record;
 v_contract uuid;
 v_contract_review jsonb;
 v_override uuid;
begin
 insert into auth.users(id,aud,role,email,created_at,updated_at)
 values(v_user,'authenticated','authenticated','part3-approval-v2@example.test',now(),now()) on conflict(id) do nothing;
 insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
 values(v_workspace,'IN','en-IN','INR',v_user) on conflict(workspace_id) do nothing;
 insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values(v_workspace||':'||v_user::text,v_workspace,v_user,v_user,'part3-approval-v2@example.test','Part 3 Approval Owner','admin','active')
 on conflict(membership_key) do nothing;

 -- The scope-isolation test needs a second active member; seed the highest
 -- existing plan only inside this disposable test transaction.
 insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
 values(v_user,'part3-approval-v2@example.test',v_workspace,'pro','pro','active',now()-interval '1 day',now()+interval '1 year');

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

 v_result:=public.main_workspace_decide_approval_v2(v_workspace,v_user,v_request,'approve','self approval test');
 if coalesce((v_result->>'ok')::boolean,true) is true then raise exception 'Requester was allowed to approve their own restricted transaction'; end if;
 v_blocked:=false;
 begin
  update public.workspace_approval_requests set approval_snapshot=approval_snapshot||'{"tampered":true}'::jsonb where id=v_request;
 exception when insufficient_privilege then v_blocked:=sqlerrm='APPROVAL_SNAPSHOT_IMMUTABLE';
 end;
 if not v_blocked then raise exception 'Approval snapshot could be rewritten'; end if;

 update public.workspace_approval_group_steps set due_at=now()
 where request_id=v_request and group_no=1 and approver_role='manager';
 perform public.escalate_main_workspace_parallel_approval_steps(20);
 if (select status from public.workspace_approval_requests where id=v_request)<>'pending'
  or (select escalated_to_role from public.workspace_approval_group_steps where request_id=v_request and group_no=1 and approver_role='manager')<>'admin' then
  raise exception 'Approval escalation must notify the next role without approving or skipping the request';
 end if;

 update public.workspace_approval_requests set amount=501 where id=v_request;
 if (select status from public.workspace_approval_requests where id=v_request)<>'stale' then raise exception 'Material snapshot edit did not stale approval'; end if;
 if exists(select 1 from public.workspace_approval_group_steps where request_id=v_request and status='pending') then
  raise exception 'Stale approval steps were not invalidated';
 end if;

 v_result:=public.main_workspace_request_approval_v2(
  v_workspace,v_user,'expense.create','expense',null,250,'INR',
  '{"vendor":"Expiry test","amount":250,"currency_code":"INR"}'::jsonb,
  '{"document_type":"expense","risk_level":"high"}'::jsonb
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Expiry test approval request failed: %',v_result; end if;
 v_request2:=(v_result->>'request_id')::uuid;
 perform public.expire_main_workspace_approval_requests(200,now()+interval '3 days');
 if (select status from public.workspace_approval_requests where id=v_request2)<>'expired'
  or exists(select 1 from public.workspace_approval_group_steps where request_id=v_request2 and status='pending') then
  raise exception 'Expired approval was not closed without silent approval';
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
 v_used:=public.main_workspace_consume_usage_v2(v_workspace,'part3.test.usage',3,now()-interval '1 day',now()+interval '1 day',5,'part3-usage-event-1');
 if coalesce((v_used->>'ok')::boolean,false) is not true or (v_used->>'used_units')::bigint<>3 or coalesce((v_used->>'duplicate')::boolean,true) then
  raise exception 'Atomic usage counter first consume failed: %',v_used;
 end if;
 v_used:=public.main_workspace_consume_usage_v2(v_workspace,'part3.test.usage',3,now()-interval '1 day',now()+interval '1 day',5,'part3-usage-event-1');
 if coalesce((v_used->>'ok')::boolean,false) is not true or coalesce((v_used->>'duplicate')::boolean,false) is not true
  or (v_used->>'used_units')::bigint<>3 then raise exception 'Usage retry was not idempotent: %',v_used; end if;
 v_used:=public.main_workspace_consume_usage_v2(v_workspace,'part3.test.usage',3,now()-interval '1 day',now()+interval '1 day',5,'part3-usage-event-2');
 if coalesce((v_used->>'ok')::boolean,true) is not false or v_used->>'reason'<>'usage_limit_exceeded' then raise exception 'Usage limit was not enforced: %',v_used; end if;

 if has_function_privilege('authenticated','public.main_workspace_request_approval_v2(text,uuid,text,text,text,numeric,text,jsonb,jsonb)','EXECUTE')
  or not has_function_privilege('service_role','public.main_workspace_request_approval_v2(text,uuid,text,text,text,numeric,text,jsonb,jsonb)','EXECUTE') then
  raise exception 'Approval request v2 must remain server-only';
 end if;
 if has_function_privilege('authenticated','public.main_workspace_user_can_access_scope(text,uuid,text,text)','EXECUTE')
  or not has_function_privilege('service_role','public.main_workspace_user_can_access_scope(text,uuid,text,text)','EXECUTE') then
  raise exception 'Member scope resolver must remain server-only';
 end if;
 if has_table_privilege('authenticated','public.workspace_member_scope_grants','SELECT')
  or not has_table_privilege('service_role','public.workspace_member_scope_grants','SELECT')
  or has_table_privilege('authenticated','public.workspace_subscription_provider_events','SELECT')
  or not has_table_privilege('service_role','public.workspace_subscription_provider_events','SELECT')
  or has_table_privilege('authenticated','public.workspace_document_storage_cleanup','SELECT')
  or not has_table_privilege('service_role','public.workspace_document_storage_cleanup','SELECT')
  or has_table_privilege('authenticated','public.workspace_plan_catalogue','SELECT')
  or not has_table_privilege('service_role','public.workspace_plan_catalogue','SELECT') then
  raise exception 'Scope, billing and document cleanup metadata must remain server-only';
 end if;
 if has_function_privilege('authenticated','public.escalate_main_workspace_parallel_approval_steps(integer)','EXECUTE')
  or not has_function_privilege('service_role','public.escalate_main_workspace_parallel_approval_steps(integer)','EXECUTE') then
  raise exception 'Approval escalation worker must remain server-only';
 end if;
 
 insert into auth.users(id,aud,role,email,created_at,updated_at)
 values(v_member2,'authenticated','authenticated','part3-scope-member@example.test',now(),now()) on conflict(id) do nothing;
 insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values(v_workspace||':'||v_member2::text,v_workspace,v_member2,v_user,'part3-scope-member@example.test','Scoped Member','employee','active')
 on conflict(membership_key) do nothing;
 select id into v_member_id from public.workspace_members where workspace_id=v_workspace and user_id=v_member2 and status='active';
 v_grant:=public.main_workspace_set_member_scope_grant(v_workspace,v_user,v_member_id,'branch','branch-north',null);
 if coalesce((v_grant->>'ok')::boolean,false) is not true then raise exception 'Branch scope grant failed: %',v_grant; end if;
 v_grant:=public.main_workspace_set_member_scope_mode(v_workspace,v_user,v_member_id,'restricted');
 if coalesce((v_grant->>'ok')::boolean,false) is not true then raise exception 'Member scope restriction failed: %',v_grant; end if;
 if public.main_workspace_user_can_access_scope(v_workspace,v_member2,'branch','branch-north') is not true
  or public.main_workspace_user_can_access_scope(v_workspace,v_member2,'branch','branch-south') is not false
  or public.main_workspace_user_can_access_scope(v_workspace,v_member2,'workspace',null) is not false then
  raise exception 'Branch/entity scope restrictions did not deny unassigned locations';
 end if;

 insert into public.workspace_documents(
  workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,created_by,scope_type,scope_id,version_number
 ) values (
  v_workspace,v_workspace||'/version/v1.pdf','version-v1.pdf','application/pdf',8,repeat('1',64),'general',v_user,'customer','customer-1',1
 ) returning id into v_doc1;
 insert into public.workspace_documents(
  workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,created_by,scope_type,scope_id,version_group_id,version_number,previous_version_id
 ) values (
  v_workspace,v_workspace||'/version/v2.pdf','version-v2.pdf','application/pdf',8,repeat('2',64),'general',v_user,'customer','customer-1',
  (select version_group_id from public.workspace_documents where id=v_doc1),2,v_doc1
 ) returning id into v_doc2;
 if (select version_number from public.workspace_documents where id=v_doc2)<>2
  or (select previous_version_id from public.workspace_documents where id=v_doc2)<>v_doc1 then
  raise exception 'Document version lineage was not persisted';
 end if;

 if has_table_privilege('authenticated','public.workspace_usage_counters','SELECT')
  or not has_table_privilege('service_role','public.workspace_usage_counters','SELECT') then
  raise exception 'Usage counters must be server-only';
 end if; 
 -- The plan catalogue is provider-neutral and keeps all seven country/currency pairs explicit.
 if (select count(*) from public.workspace_plan_catalogue where internal_plan_key in ('free','basic','pro') and plan_version=1)<>3
  or not exists(select 1 from public.workspace_plan_entitlement_map where internal_plan_key='basic' and feature_key='lead_pipeline' and enabled) then
  raise exception 'Versioned internal plan catalogue was not seeded from the current entitlement baseline';
 end if;
 if exists (
  select plan, feature, allowed from public.plan_features
  except
  select internal_plan_key, feature_key, enabled from public.workspace_plan_entitlement_map where plan_version=1
 ) or exists (
  select internal_plan_key, feature_key, enabled from public.workspace_plan_entitlement_map
  -- Channel-specific entitlements only exist in the versioned registry.
  where plan_version=1 and internal_plan_key in ('free','basic','pro') and feature_key <> 'nova.whatsapp'
  except
  select plan, feature, allowed from public.plan_features
 ) then
  raise exception 'Free, Basic or Pro changed while copying the entitlement baseline';
 end if;
 if public.main_workspace_has_entitlement(v_workspace,'team') is not true then
  raise exception 'Active Pro subscription lost the existing team entitlement';
 end if;
 v_blocked:=false;
 for v_country in select * from (values ('IN','INR'),('US','USD'),('GB','GBP'),('AE','AED'),('CA','CAD'),('AU','AUD'),('SG','SGD')) as c(country_code,currency_code) loop
  insert into public.workspace_provider_price_objects(provider,internal_plan_key,plan_version,country_code,currency_code,provider_price_id,effective_from)
  values('paddle','basic',1,v_country.country_code,v_country.currency_code,'part3-test-'||v_country.country_code,now());
 end loop;
 if (select count(*) from public.workspace_provider_price_objects where provider='paddle' and provider_price_id like 'part3-test-%')<>7 then
  raise exception 'Seven country price/currency combinations are not represented';
 end if;
 begin
  insert into public.workspace_provider_price_objects(provider,internal_plan_key,plan_version,country_code,currency_code,provider_price_id,effective_from)
  values('paddle','basic',1,'AU','USD','part3-test-invalid',now());
 exception when check_violation then v_blocked:=true;
 end;
 if not v_blocked then raise exception 'Provider price object accepted a mismatched country/currency pair'; end if;

 insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
 values(v_paddle_workspace,'US','en-US','USD',v_user) on conflict(workspace_id) do nothing;

 if public.main_workspace_has_entitlement(v_paddle_workspace,'enterprise.consolidation') is not false
  or exists(select 1 from public.workspace_provider_price_objects where internal_plan_key='enterprise_contract') then
  raise exception 'Enterprise inherited a self-serve mapping or granted access without a contract';
 end if;
 insert into public.workspace_grandfathered_contracts(workspace_id,internal_plan_key,plan_version,contract_version,
  starts_at,ends_at,currency_code,preserved_price_minor,approved_by,reason)
 values(v_paddle_workspace,'enterprise_contract',1,'enterprise-fixture',now()-interval '1 day',now()+interval '1 day',
  'USD',10000,v_user,'Disposable Enterprise contract') returning id into v_contract;
 if public.main_workspace_has_entitlement(v_paddle_workspace,'enterprise.consolidation') is not true
  or public.main_workspace_has_entitlement(v_paddle_workspace,'enterprise.approvals') is not true
  or public.main_workspace_has_entitlement(v_paddle_workspace,'enterprise.audit_export') is not true
  or public.main_workspace_has_entitlement(v_paddle_workspace,'enterprise.security_setup') is not true
  or public.main_workspace_has_entitlement(v_paddle_workspace,'team') is not true then
  raise exception 'Signed Enterprise contract did not grant its versioned feature set';
 end if;
 update public.workspace_grandfathered_contracts set ends_at=now()-interval '1 hour' where id=v_contract;
 if public.main_workspace_has_entitlement(v_paddle_workspace,'enterprise.consolidation') is not false then
  raise exception 'Expired Enterprise contract retained access';
 end if;

 -- Simulate an independently configured Enterprise contract without seeding any customer plan.
 insert into public.workspace_plan_catalogue(internal_plan_key,plan_version,display_name,lifecycle_status)
 values('enterprise_fixture',1,'Enterprise fixture','retired'),('enterprise_fixture',2,'Enterprise fixture','active');
 insert into public.workspace_plan_entitlement_map(internal_plan_key,plan_version,feature_key,enabled)
 values('enterprise_fixture',1,'team',true),('enterprise_fixture',2,'team',false);
 insert into public.workspace_grandfathered_contracts(workspace_id,internal_plan_key,plan_version,contract_version,
  starts_at,ends_at,currency_code,approved_by,reason)
 values(v_paddle_workspace,'enterprise_fixture',1,'legacy-fixture',now()-interval '2 days',now()+interval '1 day',
  'USD',v_user,'Disposable historical entitlement') returning id into v_contract;
 if public.main_workspace_has_entitlement(v_paddle_workspace,'team') is not true then
  raise exception 'Grandfathered entitlement ignored the historical plan version';
 end if;
 insert into public.workspace_entitlement_overrides(workspace_id,feature_key,enabled,approved_by,reason)
 values(v_paddle_workspace,'team',false,v_user,'Disposable explicit denial') returning id into v_override;
 if public.main_workspace_has_entitlement(v_paddle_workspace,'team') is not false then
  raise exception 'Explicit entitlement override did not take precedence';
 end if;
 delete from public.workspace_entitlement_overrides where id=v_override;
 update public.workspace_grandfathered_contracts set ends_at=now()-interval '1 day' where id=v_contract;
 if public.main_workspace_has_entitlement(v_paddle_workspace,'team') is not false then
  raise exception 'Expired grandfathered entitlement remained active';
 end if;
 insert into public.subscriptions(
  workspace_id,user_id,plan_id,plan_name,tier,status,amount,currency,gateway,billing_period,
  provider,payment_status,amount_minor_units,country_code,locale_code,idempotency_key
 ) values (
  v_paddle_workspace,v_user,'basic_monthly','Basic Monthly','basic','created',10,'USD','paddle','month',
  'paddle','created',1000,'US','en-US','part3-paddle-order'
 ) returning id into v_subscription;

 if has_function_privilege('authenticated','public.main_workspace_review_grandfathering(text,timestamptz)','execute')
    or not has_function_privilege('service_role','public.main_workspace_review_grandfathering(text,timestamptz)','execute') then
  raise exception 'Grandfathering reconciliation report is not restricted to service operators';
 end if;
 update public.subscriptions set grandfathered_contract_id=v_contract where id=v_subscription;
 update public.workspace_grandfathered_contracts set preserved_price_minor=1200 where id=v_contract;
 v_contract_review:=public.main_workspace_review_grandfathering(v_paddle_workspace,now());
 if not coalesce(v_contract_review->'contracts' @> jsonb_build_array(
    jsonb_build_object('contract_id',v_contract,'effective_status','expired','enabled_features',1)),false)
    or not coalesce(v_contract_review->'subscriptions' @> jsonb_build_array(
    jsonb_build_object('subscription_id',v_subscription,'findings',jsonb_build_array('contract_expired','plan_version_mismatch','price_mismatch'))),false) then
  raise exception 'Grandfathering review did not flag the expired contract and mismatched plan and price: %',v_contract_review;
 end if;
 if public.main_workspace_review_grandfathering(v_workspace,now())->'contracts' is distinct from '[]'::jsonb then
  raise exception 'Grandfathering review included records from another workspace';
 end if;
 update public.subscriptions set grandfathered_contract_id=null where id=v_subscription;

 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_completed','transaction.completed',v_event_at,v_subscription,'sub_part3_test','txn_part3_test',
  'USD',1000,1000,'completed','completed','{"event_id":"evt_part3_completed"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_completed"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'ok')::boolean,false) is not true
  or (select status::text from public.subscriptions where id=v_subscription)<>'active'
  or (select provider_event_created_at from public.subscriptions where id=v_subscription)<>v_event_at then
  raise exception 'Paddle completed event did not activate the subscription: %',v_event_result;
 end if;
 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_completed','transaction.completed',v_event_at,v_subscription,'sub_part3_test','txn_part3_test',
  'USD',1000,1000,'completed','completed','{"event_id":"evt_part3_completed"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_completed"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'already_processed')::boolean,false) is not true then raise exception 'Paddle duplicate event was not idempotent: %',v_event_result; end if;
 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_stale','transaction.completed',v_event_at-interval '1 day',v_subscription,'sub_part3_test','txn_part3_stale',
  'USD',1000,1000,'completed','completed','{"event_id":"evt_part3_stale"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_stale"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'ignored')::boolean,false) is not true
  or (select count(*) from public.payment_logs where provider_payment_id='txn_part3_test')<>1 then
  raise exception 'Out-of-order Paddle event was not safely ignored: %',v_event_result;
 end if;
 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_past_due','subscription.past_due',v_event_at+interval '1 minute',v_subscription,'sub_part3_test',null,
  null,null,null,null,null,'{"event_id":"evt_part3_past_due"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_past_due"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'ok')::boolean,false) is not true
  or (select grace_until from public.subscriptions where id=v_subscription)<=(select expires_at from public.subscriptions where id=v_subscription) then
  raise exception 'Payment failure did not establish a grace period: %',v_event_result;
 end if;
 if public.main_workspace_has_entitlement(v_paddle_workspace,'lead_pipeline') is not true then
  raise exception 'Active subscription lost entitlements during configured grace period';

 end if;
 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_paused','subscription.paused',v_event_at+interval '2 minutes',v_subscription,'sub_part3_test',null,
  null,null,null,null,null,'{"event_id":"evt_part3_paused"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_paused"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'ok')::boolean,false) is not true
  or public.main_workspace_has_entitlement(v_paddle_workspace,'lead_pipeline') is not false then
  raise exception 'Paused subscription was not denied entitlement';
 end if;
 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_resumed','subscription.resumed',v_event_at+interval '3 minutes',v_subscription,'sub_part3_test',null,
  null,null,null,null,null,'{"event_id":"evt_part3_resumed"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_resumed"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'ok')::boolean,false) is not true
  or (select provider_paused from public.subscriptions where id=v_subscription) is true
  or public.main_workspace_has_entitlement(v_paddle_workspace,'lead_pipeline') is not true then
  raise exception 'Resumed subscription did not restore entitlement';
 end if;
 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_canceled','subscription.canceled',v_event_at+interval '4 minutes',v_subscription,'sub_part3_test',null,
  null,null,null,null,null,'{"event_id":"evt_part3_canceled"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_canceled"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'ok')::boolean,false) is not true
  or (select cancel_at_period_end from public.subscriptions where id=v_subscription) is not true
  or public.main_workspace_has_entitlement(v_paddle_workspace,'lead_pipeline') is not true then
  raise exception 'Cancellation did not preserve access through the paid-through period';
 end if;
 v_event_result:=public.apply_paddle_subscription_webhook_event(
  'evt_part3_refunded','transaction.refunded',v_event_at+interval '5 minutes',v_subscription,'sub_part3_test','txn_part3_refund',
  'USD',1000,1000,'refunded','refunded','{"event_id":"evt_part3_refunded"}'::jsonb,
  encode(extensions.digest('{"event_id":"evt_part3_refunded"}','sha256'),'hex')
 );
 if coalesce((v_event_result->>'ok')::boolean,false) is not true
  or (select provider_paused from public.subscriptions where id=v_subscription) is not true
  or (select refund_status from public.subscriptions where id=v_subscription)<>'success'
  or public.main_workspace_has_entitlement(v_paddle_workspace,'lead_pipeline') is not false then
  raise exception 'Refund event was not safely flagged for access review';
 end if;

end $$;
select 'PASS: granular permissions, parallel approvals, snapshot invalidation, expiry metadata and atomic usage limits';
rollback;
