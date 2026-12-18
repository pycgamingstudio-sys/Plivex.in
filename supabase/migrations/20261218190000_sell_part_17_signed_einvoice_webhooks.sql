-- Part 17: dedicated signed e-invoice provider callback subscription and result recorder.
begin;

create or replace function public.main_workspace_create_einvoice_webhook_subscription(
 p_workspace_id text,p_user_id uuid,p_label text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,vault
as $function$
declare v_secret text;v_secret_name text;v_subscription_id uuid;
begin
 if p_user_id is distinct from auth.uid() or not exists(
  select 1 from public.workspace_members where workspace_id=p_workspace_id
   and user_id=p_user_id and status='active' and role in ('admin','manager')
 ) then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 if p_label is null or length(btrim(p_label)) not between 2 and 100 then
  return jsonb_build_object('ok',false,'error','INVALID_WEBHOOK_SUBSCRIPTION');
 end if;
 v_secret:=encode(gen_random_bytes(32),'hex');
 v_secret_name:='plivex_einvoice_webhook_'||gen_random_uuid()::text;
 perform vault.create_secret(v_secret,v_secret_name,'Private signing secret for Plivex e-invoice provider callback');
 insert into public.workspace_webhook_subscriptions(workspace_id,provider_key,label,secret_name,event_types,created_by)
 values(p_workspace_id,'custom',btrim(p_label),v_secret_name,array['einvoice.provider_result']::text[],p_user_id)
 returning id into v_subscription_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,outcome,metadata)
 values(p_workspace_id,p_user_id,'webhook.subscription_created','webhook_subscription',
  v_subscription_id::text,gen_random_uuid(),'success',jsonb_build_object('provider_key','custom','event_types',array['einvoice.provider_result']));
 return jsonb_build_object('ok',true,'subscription_id',v_subscription_id,'provider_key','custom',
  'event_types',array['einvoice.provider_result'],'secret',v_secret);
end;
$function$;

create unique index if not exists workspace_einvoice_provider_event_uidx
 on public.workspace_einvoice_submission_events(workspace_id,provider_event_id)
 where provider_event_id is not null;

create or replace function public.service_record_workspace_einvoice_webhook_result(
 p_workspace_id text,p_subscription_id uuid,p_record_id uuid,p_provider_code text,p_provider_event_id text,
 p_status text,p_provider_submission_id text,p_response_metadata jsonb,p_validation_errors jsonb,
 p_signed_archive_path text,p_content_sha256 text,p_irn text,p_acknowledgement_number text,
 p_acknowledgement_date timestamptz,p_signed_invoice jsonb,p_signed_qr_code text,p_payload_sha256 text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_record public.workspace_einvoice_records%rowtype;v_existing public.workspace_einvoice_submission_events%rowtype;
 v_event text;v_meta jsonb;
begin
 if p_provider_event_id is null or length(p_provider_event_id) not between 1 and 180
  or p_provider_code is null or length(p_provider_code) not between 2 and 80
  or p_status not in ('submitted','acknowledged','rejected','failed')
  or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$'
  or (p_content_sha256 is not null and p_content_sha256 !~ '^[0-9a-f]{64}$')
  or (p_signed_archive_path is not null and length(p_signed_archive_path)>500)
  or (p_signed_qr_code is not null and length(p_signed_qr_code)>12000)
  or jsonb_typeof(coalesce(p_response_metadata,'{}'::jsonb))<>'object'
  or jsonb_typeof(coalesce(p_validation_errors,'[]'::jsonb))<>'array'
  or (p_signed_invoice is not null and jsonb_typeof(p_signed_invoice)<>'object')
  or (p_status='acknowledged' and (nullif(btrim(coalesce(p_irn,'')),'') is null
   or nullif(btrim(coalesce(p_acknowledgement_number,'')),'') is null or p_acknowledgement_date is null)) then
  return jsonb_build_object('ok',false,'reason','invalid_einvoice_webhook');
 end if;
 if not exists(select 1 from public.workspace_webhook_subscriptions s
  where s.id=p_subscription_id and s.workspace_id=p_workspace_id and s.provider_key='custom'
   and s.is_active and 'einvoice.provider_result'=any(s.event_types)) then
  return jsonb_build_object('ok',false,'reason','einvoice_subscription_not_active');
 end if;
 select * into v_record from public.workspace_einvoice_records
 where workspace_id=p_workspace_id and id=p_record_id for update;
 if not found or v_record.provider is distinct from p_provider_code then
  return jsonb_build_object('ok',false,'reason','einvoice_record_or_provider_mismatch');
 end if;
 select * into v_existing from public.workspace_einvoice_submission_events
 where workspace_id=p_workspace_id and provider_event_id=p_provider_event_id for update;
 if found then
  if v_existing.response_metadata->>'webhook_payload_sha256' is distinct from p_payload_sha256 then
   return jsonb_build_object('ok',false,'reason','provider_event_id_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'event_id',v_existing.id);
 end if;
 if v_record.status in ('acknowledged','cancelled') then
  return jsonb_build_object('ok',false,'reason','einvoice_record_final');
 end if;
 v_meta:=coalesce(p_response_metadata,'{}'::jsonb)||jsonb_build_object('webhook_payload_sha256',p_payload_sha256);
 update public.workspace_einvoice_records set status=p_status,
  provider_submission_id=coalesce(p_provider_submission_id,provider_submission_id),
  response_metadata=v_meta,validation_errors=coalesce(p_validation_errors,'[]'::jsonb),
  submitted_at=case when p_status='submitted' then coalesce(submitted_at,now()) else submitted_at end,
  rejected_at=case when p_status='rejected' then now() else null end,
  signed_archive_path=coalesce(p_signed_archive_path,signed_archive_path),
  content_sha256=coalesce(p_content_sha256,content_sha256),
  irn=coalesce(p_irn,irn),acknowledgement_number=coalesce(p_acknowledgement_number,acknowledgement_number),
  acknowledgement_date=coalesce(p_acknowledgement_date,acknowledgement_date),
  signed_invoice=coalesce(p_signed_invoice,signed_invoice),signed_qr_code=coalesce(p_signed_qr_code,signed_qr_code),
  submission_attempts=submission_attempts+case when p_status in ('submitted','failed') then 1 else 0 end,
  updated_by=null,updated_at=now()
 where workspace_id=p_workspace_id and id=p_record_id;
 v_event:=case p_status when 'submitted' then 'submitted' when 'acknowledged' then 'acknowledged'
  when 'rejected' then 'rejected' else 'failed' end;
 insert into public.workspace_einvoice_submission_events(workspace_id,einvoice_record_id,event_type,
  provider_code,provider_event_id,response_metadata,validation_errors,content_sha256)
 values(p_workspace_id,p_record_id,v_event,p_provider_code,p_provider_event_id,v_meta,
  coalesce(p_validation_errors,'[]'::jsonb),p_content_sha256);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,null,'einvoice.provider_webhook_received','einvoice_record',p_record_id::text,
  jsonb_build_object('provider_code',p_provider_code,'provider_event_id',p_provider_event_id,'status',p_status));
 return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

revoke all on function public.main_workspace_create_einvoice_webhook_subscription(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_create_einvoice_webhook_subscription(text,uuid,text) to authenticated;
revoke all on function public.service_record_workspace_einvoice_webhook_result(text,uuid,uuid,text,text,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.service_record_workspace_einvoice_webhook_result(text,uuid,uuid,text,text,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text,text) to service_role;

commit;

  or (p_content_sha256 is not null and p_content_sha256 !~ '^[0-9a-f]{64}(coalesce(p_response_metadata,'{}'::jsonb))<>'object'
  or jsonb_typeof(coalesce(p_validation_errors,'[]'::jsonb))<>'array'
  or (p_signed_invoice is not null and jsonb_typeof(p_signed_invoice)<>'object')
  or (p_status='acknowledged' and (nullif(btrim(coalesce(p_irn,'')),'') is null
   or nullif(btrim(coalesce(p_acknowledgement_number,'')),'') is null or p_acknowledgement_date is null)) then
  return jsonb_build_object('ok',false,'reason','invalid_einvoice_webhook');
 end if;
 if not exists(select 1 from public.workspace_webhook_subscriptions s
  where s.id=p_subscription_id and s.workspace_id=p_workspace_id and s.provider_key='custom'
   and s.is_active and 'einvoice.provider_result'=any(s.event_types)) then
  return jsonb_build_object('ok',false,'reason','einvoice_subscription_not_active');
 end if;
 select * into v_record from public.workspace_einvoice_records
 where workspace_id=p_workspace_id and id=p_record_id for update;
 if not found or v_record.provider is distinct from p_provider_code then
  return jsonb_build_object('ok',false,'reason','einvoice_record_or_provider_mismatch');
 end if;
 select * into v_existing from public.workspace_einvoice_submission_events
 where workspace_id=p_workspace_id and provider_event_id=p_provider_event_id for update;
 if found then
  if v_existing.response_metadata->>'webhook_payload_sha256' is distinct from p_payload_sha256 then
   return jsonb_build_object('ok',false,'reason','provider_event_id_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'event_id',v_existing.id);
 end if;
 if v_record.status in ('acknowledged','cancelled') then
  return jsonb_build_object('ok',false,'reason','einvoice_record_final');
 end if;
 v_meta:=coalesce(p_response_metadata,'{}'::jsonb)||jsonb_build_object('webhook_payload_sha256',p_payload_sha256);
 update public.workspace_einvoice_records set status=p_status,
  provider_submission_id=coalesce(p_provider_submission_id,provider_submission_id),
  response_metadata=v_meta,validation_errors=coalesce(p_validation_errors,'[]'::jsonb),
  submitted_at=case when p_status='submitted' then coalesce(submitted_at,now()) else submitted_at end,
  rejected_at=case when p_status='rejected' then now() else null end,
  signed_archive_path=coalesce(p_signed_archive_path,signed_archive_path),
  content_sha256=coalesce(p_content_sha256,content_sha256),
  irn=coalesce(p_irn,irn),acknowledgement_number=coalesce(p_acknowledgement_number,acknowledgement_number),
  acknowledgement_date=coalesce(p_acknowledgement_date,acknowledgement_date),
  signed_invoice=coalesce(p_signed_invoice,signed_invoice),signed_qr_code=coalesce(p_signed_qr_code,signed_qr_code),
  submission_attempts=submission_attempts+case when p_status in ('submitted','failed') then 1 else 0 end,
  updated_by=null,updated_at=now()
 where workspace_id=p_workspace_id and id=p_record_id;
 v_event:=case p_status when 'submitted' then 'submitted' when 'acknowledged' then 'acknowledged'
  when 'rejected' then 'rejected' else 'failed' end;
 insert into public.workspace_einvoice_submission_events(workspace_id,einvoice_record_id,event_type,
  provider_code,provider_event_id,response_metadata,validation_errors,content_sha256)
 values(p_workspace_id,p_record_id,v_event,p_provider_code,p_provider_event_id,v_meta,
  coalesce(p_validation_errors,'[]'::jsonb),p_content_sha256);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,null,'einvoice.provider_webhook_received','einvoice_record',p_record_id::text,
  jsonb_build_object('provider_code',p_provider_code,'provider_event_id',p_provider_event_id,'status',p_status));
 return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

revoke all on function public.main_workspace_create_einvoice_webhook_subscription(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_create_einvoice_webhook_subscription(text,uuid,text) to authenticated;
revoke all on function public.service_record_workspace_einvoice_webhook_result(text,uuid,uuid,text,text,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.service_record_workspace_einvoice_webhook_result(text,uuid,uuid,text,text,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text,text) to service_role;

commit;
)
  or (p_signed_archive_path is not null and length(p_signed_archive_path)>500)
  or (p_signed_qr_code is not null and length(p_signed_qr_code)>12000)
  or jsonb_typeof(coalesce(p_response_metadata,'{}'::jsonb))<>'object'
  or jsonb_typeof(coalesce(p_validation_errors,'[]'::jsonb))<>'array'
  or (p_signed_invoice is not null and jsonb_typeof(p_signed_invoice)<>'object')
  or (p_status='acknowledged' and (nullif(btrim(coalesce(p_irn,'')),'') is null
   or nullif(btrim(coalesce(p_acknowledgement_number,'')),'') is null or p_acknowledgement_date is null)) then
  return jsonb_build_object('ok',false,'reason','invalid_einvoice_webhook');
 end if;
 if not exists(select 1 from public.workspace_webhook_subscriptions s
  where s.id=p_subscription_id and s.workspace_id=p_workspace_id and s.provider_key='custom'
   and s.is_active and 'einvoice.provider_result'=any(s.event_types)) then
  return jsonb_build_object('ok',false,'reason','einvoice_subscription_not_active');
 end if;
 select * into v_record from public.workspace_einvoice_records
 where workspace_id=p_workspace_id and id=p_record_id for update;
 if not found or v_record.provider is distinct from p_provider_code then
  return jsonb_build_object('ok',false,'reason','einvoice_record_or_provider_mismatch');
 end if;
 select * into v_existing from public.workspace_einvoice_submission_events
 where workspace_id=p_workspace_id and provider_event_id=p_provider_event_id for update;
 if found then
  if v_existing.response_metadata->>'webhook_payload_sha256' is distinct from p_payload_sha256 then
   return jsonb_build_object('ok',false,'reason','provider_event_id_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'event_id',v_existing.id);
 end if;
 if v_record.status in ('acknowledged','cancelled') then
  return jsonb_build_object('ok',false,'reason','einvoice_record_final');
 end if;
 v_meta:=coalesce(p_response_metadata,'{}'::jsonb)||jsonb_build_object('webhook_payload_sha256',p_payload_sha256);
 update public.workspace_einvoice_records set status=p_status,
  provider_submission_id=coalesce(p_provider_submission_id,provider_submission_id),
  response_metadata=v_meta,validation_errors=coalesce(p_validation_errors,'[]'::jsonb),
  submitted_at=case when p_status='submitted' then coalesce(submitted_at,now()) else submitted_at end,
  rejected_at=case when p_status='rejected' then now() else null end,
  signed_archive_path=coalesce(p_signed_archive_path,signed_archive_path),
  content_sha256=coalesce(p_content_sha256,content_sha256),
  irn=coalesce(p_irn,irn),acknowledgement_number=coalesce(p_acknowledgement_number,acknowledgement_number),
  acknowledgement_date=coalesce(p_acknowledgement_date,acknowledgement_date),
  signed_invoice=coalesce(p_signed_invoice,signed_invoice),signed_qr_code=coalesce(p_signed_qr_code,signed_qr_code),
  submission_attempts=submission_attempts+case when p_status in ('submitted','failed') then 1 else 0 end,
  updated_by=null,updated_at=now()
 where workspace_id=p_workspace_id and id=p_record_id;
 v_event:=case p_status when 'submitted' then 'submitted' when 'acknowledged' then 'acknowledged'
  when 'rejected' then 'rejected' else 'failed' end;
 insert into public.workspace_einvoice_submission_events(workspace_id,einvoice_record_id,event_type,
  provider_code,provider_event_id,response_metadata,validation_errors,content_sha256)
 values(p_workspace_id,p_record_id,v_event,p_provider_code,p_provider_event_id,v_meta,
  coalesce(p_validation_errors,'[]'::jsonb),p_content_sha256);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,null,'einvoice.provider_webhook_received','einvoice_record',p_record_id::text,
  jsonb_build_object('provider_code',p_provider_code,'provider_event_id',p_provider_event_id,'status',p_status));
 return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

revoke all on function public.main_workspace_create_einvoice_webhook_subscription(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_create_einvoice_webhook_subscription(text,uuid,text) to authenticated;
revoke all on function public.service_record_workspace_einvoice_webhook_result(text,uuid,uuid,text,text,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.service_record_workspace_einvoice_webhook_result(text,uuid,uuid,text,text,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text,text) to service_role;

commit;
