begin;

create or replace function public.main_workspace_marketing_review_event(
 w text,
 p_event uuid,
 p_decision text
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
 v_actor uuid:=auth.uid();
 v_event public.workspace_marketing_automation_events%rowtype;
begin
 if v_actor is null or not business_access.marketing_access(w) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_decision is null or p_decision not in ('processed','skipped') then
   return jsonb_build_object('ok',false,'reason','invalid_decision');
 end if;
 select * into v_event
 from public.workspace_marketing_automation_events
 where workspace_id=w and id=p_event and status='pending_review'
 for update;
 if not found then
   return jsonb_build_object('ok',false,'reason','event_not_pending');
 end if;
 update public.workspace_marketing_automation_events
 set status=p_decision
 where workspace_id=w and id=p_event and status='pending_review';
 if not found then
   return jsonb_build_object('ok',false,'reason','event_not_pending');
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(w,v_actor,'marketing.trigger_event_'||p_decision,'marketing_trigger_event',p_event::text,
   jsonb_build_object('rule_id',v_event.rule_id,'event_type',v_event.event_type,'source_entity_id',v_event.source_entity_id));
 return jsonb_build_object('ok',true,'id',p_event,'status',p_decision);
end;
$function$;

revoke all on function public.main_workspace_marketing_review_event(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_marketing_review_event(text,uuid,text) to authenticated;

commit;
