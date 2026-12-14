begin;

-- The existing worker handles conditions, concurrency, deduplication and retries. Its
-- task insert is the only place a matching rule can submit this approval request.
create function business_access.queue_workflow_approval_review() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare r public.workspace_automation_rules%rowtype; e public.workspace_event_outbox%rowtype;
 request_type text; required_permission text; currency text; result jsonb; review_code text;
begin
 select * into r from public.workspace_automation_rules x where x.workspace_id=new.workspace_id and x.id=new.rule_id and x.is_active;
 review_code:=r.action_config->>'approval_review';
 if review_code is null then return new; end if;
 select * into e from public.workspace_event_outbox x where x.workspace_id=new.workspace_id and x.id=new.source_event_id and x.event_type=r.event_type;
 case
  when review_code='invoice_issue' and e.event_type in ('business.contract_signed','business.deal_updated') then
   request_type:='invoice.issue'; required_permission:='invoice.issue';
  when review_code='campaign_send' and e.event_type='business.campaign_queued' then
   request_type:='marketing.send'; required_permission:='message.send';
  when review_code='file_export' and e.event_type='business.import_applied' then
   request_type:='document.export'; required_permission:='document.export';
  else return new;
 end case;
 select currency_code into currency from public.workspace_settings where workspace_id=new.workspace_id;
 if not public.main_workspace_user_can_access_scope(new.workspace_id,r.created_by,'workspace','*')
   or not public.main_workspace_user_has_permission(new.workspace_id,r.created_by,'workspace.configure')
   or not public.main_workspace_user_has_permission(new.workspace_id,r.created_by,required_permission) then
  result:=jsonb_build_object('ok',false,'reason','author_access_changed');
 else
  -- A review snapshot cannot be used as the approval for a real invoice, transmission
  -- or export: those write paths require their own entity ID and full operation snapshot.
  result:=public.main_workspace_request_approval_v2(new.workspace_id,r.created_by,request_type,'automation_review',new.id::text,0,currency,
   jsonb_build_object('intent_only',true,'title',new.title,'source_event_id',e.id,'event_type',e.event_type,'entity_id',e.entity_id,'rule_id',r.id),
   jsonb_build_object('document_type','automation_review','risk_level','high'));
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata,correlation_id)
 values(new.workspace_id,r.created_by,'automation.approval_review','automation_task',new.id::text,
  jsonb_build_object('event_id',e.id,'approval_type',request_type,'result',result),gen_random_uuid());
 return new;
end $$;
revoke all on function business_access.queue_workflow_approval_review() from public,anon,authenticated;
create trigger workflow_approval_review after insert on public.workspace_automation_tasks
 for each row execute function business_access.queue_workflow_approval_review();
commit;
