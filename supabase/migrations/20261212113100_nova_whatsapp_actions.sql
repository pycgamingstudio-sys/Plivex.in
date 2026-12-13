begin;
create function public.main_workspace_wa_review_permission(operation text)
returns text language sql immutable security invoker set search_path=pg_catalog,public as $$
 select case operation when 'payment' then 'bank.pay' when 'delete' then 'invoice.delete_deactivate'
  when 'bulk_send' then 'message.send' when 'invoice_send' then 'message.send' when 'role_change' then 'team.manage' end;
$$;
revoke all on function public.main_workspace_wa_review_permission(text) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_review_permission(text) to service_role;

create function public.main_workspace_wa_tool(link_key uuid,event_key uuid,command text,payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 l public.nova_wa_links%rowtype; d public.nova_wa_drafts%rowtype;
 result jsonb; v_fingerprint text; previous_claim text; kind text; draft_key uuid; reserved int;
begin
 select * into l from public.nova_wa_links x where x.id=link_key and x.state='linked' and x.expires_at>now()
  and exists(select 1 from public.nova_wa_events e where e.id=event_key and e.sender_hash=x.sender_hash
    and e.created_by=x.created_by and e.workspace_id=x.workspace_id and e.counted and e.created_at>now()-interval '5 minutes')
  and exists(select 1 from public.workspace_members m where m.workspace_id=x.workspace_id and m.user_id=x.created_by and m.status='active')
  and public.main_workspace_wa_entitled(x.workspace_id) for share;
 if not found then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 if not public.main_workspace_user_can_access_scope(l.workspace_id,l.created_by,'workspace','*') then
   return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
 end if;
 if command='list_my_tasks' then
  if not public.main_workspace_user_has_permission(l.workspace_id,l.created_by,'tasks.read')
   or not exists(select 1 from public.workspace_settings w where w.workspace_id=l.workspace_id and w.business_os_tasks_enabled)
   then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
  select jsonb_build_object('ok',true,'count',count(*)) into result from public.workspace_tasks
   where workspace_id=l.workspace_id and assignee=l.created_by and status<>'done' and deleted_at is null and linked_entity_id is null;
 elsif command='reserve_media' then
  perform pg_advisory_xact_lock(hashtextextended(l.workspace_id,143));
  select coalesce(sum(token_units),0) into reserved from public.nova_wa_events
   where workspace_id=l.workspace_id and counted and created_at>=date_trunc('day',now(),'UTC');
  if reserved>=65536 or not exists(select 1 from public.nova_wa_events e where e.id=event_key and e.media and e.token_units=0)
    or not public.main_workspace_nova_reserve(l.workspace_id,l.created_by,8192) then
   result:=jsonb_build_object('ok',false);
  else
   update public.nova_wa_events set token_units=8192,updated_at=now() where id=event_key;
   result:=jsonb_build_object('ok',true);
  end if;
 elsif command='approval_preview' then
  if public.main_workspace_wa_review_permission(payload->>'operation') is null or
    not public.main_workspace_user_has_permission(l.workspace_id,l.created_by,'approval.request') or
    not public.main_workspace_user_has_permission(l.workspace_id,l.created_by,public.main_workspace_wa_review_permission(payload->>'operation')) or
    (payload->>'operation'='invoice_send' and not public.main_workspace_user_has_permission(l.workspace_id,l.created_by,'invoice.read')) or
    (payload->>'operation'='role_change' and not public.main_workspace_user_has_permission(l.workspace_id,l.created_by,'workspace.administer'))
   then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
  insert into public.nova_wa_drafts(workspace_id,created_by,link_id,kind,details)
  values(l.workspace_id,l.created_by,l.id,'business_request',jsonb_build_object(
   'operation',payload->>'operation','reference',left(coalesce(payload->>'reference',''),240),
   'category',case payload->>'operation' when 'payment' then 'Payment review' when 'delete' then 'Invoice deletion review'
    when 'bulk_send' then 'Bulk send review' when 'invoice_send' then 'Send invoice review' else 'Role change review' end))
  returning id into draft_key;
  result:=jsonb_build_object('ok',true,'id',draft_key);
 elsif command in ('task_preview','document_preview','business_preview') then
  kind:=case command when 'task_preview' then 'task' when 'document_preview' then 'document' else 'business_request' end;
  if kind='task' and not public.main_workspace_user_has_permission(l.workspace_id,l.created_by,'tasks.write') then
   return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
  end if;
  v_fingerprint:=payload->>'fingerprint';
  perform pg_advisory_xact_lock(hashtextextended(l.workspace_id,144));
  if exists(select 1 from public.nova_wa_drafts x where x.workspace_id=l.workspace_id
    and (x.fingerprint=v_fingerprint or x.secondary_fingerprint=payload->>'secondary_fingerprint' or x.file_fingerprint=payload->>'file_fingerprint') and x.expires_at>now() and x.deleted_at is null
    and x.state in ('review','saved')) then
    return jsonb_build_object('ok',false,'error','POSSIBLE_DUPLICATE');
  end if;
  insert into public.nova_wa_drafts(workspace_id,created_by,link_id,kind,details,fingerprint,secondary_fingerprint,file_fingerprint,media_source_id,media_mime)
  values(l.workspace_id,l.created_by,l.id,kind,payload-array['fingerprint','secondary_fingerprint','file_fingerprint','media_source_id','media_mime'],v_fingerprint,payload->>'secondary_fingerprint',payload->>'file_fingerprint',payload->>'media_source_id',payload->>'media_mime')
  returning id into draft_key;
  result:=jsonb_build_object('ok',true,'id',draft_key);
 elsif command in ('task_confirm','draft_cancel') then
  select * into d from public.nova_wa_drafts x where x.id=(payload->>'id')::uuid and x.workspace_id=l.workspace_id
   and x.created_by=l.created_by and x.link_id=l.id and x.state='review' and x.deleted_at is null and x.expires_at>now() for update;
  if not found then return jsonb_build_object('ok',false,'error','DRAFT_UNAVAILABLE'); end if;
  if command='draft_cancel' then
   update public.nova_wa_drafts set state='cancelled',deleted_at=now(),updated_at=now() where id=d.id;
   result:=jsonb_build_object('ok',true);
  elsif d.kind='task' and d.whatsapp_edit_requested_at is null then
   previous_claim:=current_setting('request.jwt.claim.sub',true);
   perform set_config('request.jwt.claim.sub',l.created_by::text,true);
   result:=public.main_workspace_task_command(l.workspace_id,'create_task',jsonb_build_object('title',d.details->>'title'),d.id);
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   if (result->>'ok')::boolean then update public.nova_wa_drafts set state='saved',updated_at=now() where id=d.id; end if;
  else return jsonb_build_object('ok',false,'error','OPEN_IN_APP'); end if;
 else return jsonb_build_object('ok',false,'error','INVALID_REQUEST'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(l.workspace_id,l.created_by,'nova.whatsapp_tool','workspace',l.workspace_id,event_key,
  jsonb_build_object('tool',command,'ok',coalesce(result->'ok','false'::jsonb)));
 return result;
end $$;
revoke all on function public.main_workspace_wa_tool(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_tool(uuid,uuid,text,jsonb) to service_role;
commit;
