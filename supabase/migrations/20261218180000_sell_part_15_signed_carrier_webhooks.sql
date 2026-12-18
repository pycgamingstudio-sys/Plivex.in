-- Part 15: signed, provider-neutral carrier tracking webhook adapter.
-- External carriers normalize their events to the documented Plivex envelope.
begin;

create or replace function public.main_workspace_create_webhook_subscription(
 p_workspace_id text,p_user_id uuid,p_provider_key text,p_label text,p_event_types text[]
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,vault
as $function$
declare v_secret text;v_secret_name text;v_subscription_id uuid;
begin
 if p_user_id is distinct from auth.uid() or not exists(
  select 1 from public.workspace_members where workspace_id=p_workspace_id
   and user_id=p_user_id and status='active' and role in ('admin','manager')
 ) then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 if p_provider_key not in ('shopify','custom') or p_label is null
  or length(btrim(p_label)) not between 2 and 100 or p_event_types is null
  or cardinality(p_event_types) not between 1 and 8
  or cardinality(p_event_types)<>(select count(distinct x) from unnest(p_event_types) x) then
  return jsonb_build_object('ok',false,'error','INVALID_WEBHOOK_SUBSCRIPTION');
 end if;
 if p_provider_key='shopify' and not (p_event_types <@ array[
  'orders/create','orders/updated','products/create','products/update','inventory_levels/update'
 ]::text[]) then return jsonb_build_object('ok',false,'error','INVALID_SHOPIFY_TOPICS'); end if;
 if p_provider_key='custom' and not (p_event_types <@ array[
  'invoice.created','invoice.status_changed','lead.created','lead.stage_changed','expense.created',
  'stock.low_stock','carrier.tracking_updated'
 ]::text[]) then return jsonb_build_object('ok',false,'error','INVALID_CUSTOM_EVENT_TYPES'); end if;
 if p_provider_key='custom' then
  v_secret:=encode(gen_random_bytes(32),'hex');
  v_secret_name:='plivex_webhook_'||gen_random_uuid()::text;
  perform vault.create_secret(v_secret,v_secret_name,'Private signing secret for Plivex workspace webhook subscription');
 end if;
 insert into public.workspace_webhook_subscriptions(workspace_id,provider_key,label,secret_name,event_types,created_by)
 values(p_workspace_id,p_provider_key,btrim(p_label),v_secret_name,p_event_types,p_user_id)
 returning id into v_subscription_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,outcome,metadata)
 values(p_workspace_id,p_user_id,'webhook.subscription_created','webhook_subscription',
  v_subscription_id::text,gen_random_uuid(),'success',
  jsonb_build_object('provider_key',p_provider_key,'event_count',cardinality(p_event_types)));
 return jsonb_build_object('ok',true,'subscription_id',v_subscription_id,'provider_key',p_provider_key,
  'event_types',p_event_types,'secret',v_secret);
end;
$function$;

create or replace function public.service_record_carrier_tracking_event(
 p_workspace_id text,p_subscription_id uuid,p_fulfilment_id uuid,p_provider_event_id text,
 p_carrier_code text,p_tracking_number text,p_event_type text,p_event_at timestamptz,
 p_location text,p_description text,p_payload_sha256 text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_f public.sales_fulfilments%rowtype;v_existing public.sales_fulfilment_tracking_events%rowtype;
 v_state text;v_fingerprint text;v_id uuid;v_key uuid;
begin
 if p_provider_event_id is null or length(p_provider_event_id) not between 1 and 180
  or p_carrier_code is null or length(p_carrier_code) not between 1 and 40
  or p_tracking_number is null or length(p_tracking_number) not between 1 and 120
  or p_event_type not in ('picked_up','in_transit','out_for_delivery','delivery_failed','returned_to_sender','delivered')
  or p_event_at is null or p_event_at>now()+interval '1 day'
  or length(coalesce(p_location,''))>160 or length(coalesce(p_description,''))>1000
  or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}
  return jsonb_build_object('ok',false,'reason','invalid_carrier_event');
 end if;
 if not exists(select 1 from public.workspace_webhook_subscriptions s
  where s.id=p_subscription_id and s.workspace_id=p_workspace_id and s.provider_key='custom'
   and s.is_active and 'carrier.tracking_updated'=any(s.event_types)) then
  return jsonb_build_object('ok',false,'reason','carrier_subscription_not_active');
 end if;
 select * into v_f from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id
  and lower(carrier_code)=lower(p_carrier_code) and tracking_number=p_tracking_number
 for update;
 if not found then return jsonb_build_object('ok',false,'reason','carrier_fulfilment_not_found'); end if;
 if v_f.status in ('closed','cancelled') then return jsonb_build_object('ok',false,'reason','fulfilment_closed'); end if;
 v_fingerprint:=encode(sha256(convert_to(jsonb_build_object('fulfilment_id',p_fulfilment_id,
  'event_type',p_event_type,'event_at',p_event_at,'location',p_location,'description',p_description)::text,'UTF8')),'hex');
 select * into v_existing from public.sales_fulfilment_tracking_events
 where workspace_id=p_workspace_id and provider_event_id=p_provider_event_id for update;
 if found then
  if v_existing.request_fingerprint<>v_fingerprint then
   return jsonb_build_object('ok',false,'reason','provider_event_id_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'event_id',v_existing.id);
 end if;
 v_state:=case when p_event_type in ('picked_up','in_transit') then 'in_transit'
  when p_event_type='out_for_delivery' then 'out_for_delivery'
  when p_event_type='delivery_failed' then 'delivery_failed'
  when p_event_type='returned_to_sender' then 'return_to_sender'
  when p_event_type='delivered' then 'carrier_delivered' end;
 v_key:=md5(p_workspace_id||':'||p_provider_event_id)::uuid;
 insert into public.sales_fulfilment_tracking_events(workspace_id,fulfilment_id,event_type,event_source,
  event_at,location,description,provider_event_id,idempotency_key,request_fingerprint,created_by)
 values(p_workspace_id,p_fulfilment_id,p_event_type,'provider',p_event_at,
  nullif(btrim(p_location),''),nullif(btrim(p_description),''),p_provider_event_id,v_key,v_fingerprint,null)
 returning id into v_id;
 update public.sales_fulfilments set delivery_state=v_state,updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload,occurred_at)
 values(p_workspace_id,case when p_event_type='delivery_failed' then 'sales.delivery_failed'
  when p_event_type='returned_to_sender' then 'sales.return_to_sender' else 'sales.fulfilment_tracking_changed' end,
  'sales_fulfilment',p_fulfilment_id::text,'carrier-event:'||p_workspace_id||':'||p_provider_event_id,
  jsonb_build_object('tracking_event_id',v_id,'provider_event_id',p_provider_event_id,
   'event_type',p_event_type,'delivery_state',v_state),p_event_at)
 on conflict(dedupe_key) do nothing;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,null,'fulfilment.carrier_event_received','sales_fulfilment',p_fulfilment_id::text,
  jsonb_build_object('tracking_event_id',v_id,'provider_event_id',p_provider_event_id,
   'event_type',p_event_type,'payload_sha256',p_payload_sha256));
 return jsonb_build_object('ok',true,'event_id',v_id,'delivery_state',v_state);
end;
$function$;

revoke all on function public.main_workspace_create_webhook_subscription(text,uuid,text,text,text[]) from public,anon;
grant execute on function public.main_workspace_create_webhook_subscription(text,uuid,text,text,text[]) to authenticated;
revoke all on function public.service_record_carrier_tracking_event(text,uuid,uuid,text,text,text,text,timestamptz,text,text,text) from public,anon,authenticated;
grant execute on function public.service_record_carrier_tracking_event(text,uuid,uuid,text,text,text,text,timestamptz,text,text,text) to service_role;

commit;
 then
  return jsonb_build_object('ok',false,'reason','invalid_carrier_event');
 end if;
 if not exists(select 1 from public.workspace_webhook_subscriptions s
  where s.id=p_subscription_id and s.workspace_id=p_workspace_id and s.provider_key='custom'
   and s.is_active and 'carrier.tracking_updated'=any(s.event_types)) then
  return jsonb_build_object('ok',false,'reason','carrier_subscription_not_active');
 end if;
 select * into v_f from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id
  and lower(carrier_code)=lower(p_carrier_code) and tracking_number=p_tracking_number
 for update;
 if not found then return jsonb_build_object('ok',false,'reason','carrier_fulfilment_not_found'); end if;
 if v_f.status in ('closed','cancelled') then return jsonb_build_object('ok',false,'reason','fulfilment_closed'); end if;
 v_fingerprint:=encode(sha256(convert_to(jsonb_build_object('fulfilment_id',p_fulfilment_id,
  'event_type',p_event_type,'event_at',p_event_at,'location',p_location,'description',p_description)::text,'UTF8')),'hex');
 select * into v_existing from public.sales_fulfilment_tracking_events
 where workspace_id=p_workspace_id and provider_event_id=p_provider_event_id for update;
 if found then
  if v_existing.request_fingerprint<>v_fingerprint then
   return jsonb_build_object('ok',false,'reason','provider_event_id_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'event_id',v_existing.id);
 end if;
 v_state:=case when p_event_type in ('picked_up','in_transit') then 'in_transit'
  when p_event_type='out_for_delivery' then 'out_for_delivery'
  when p_event_type='delivery_failed' then 'delivery_failed'
  when p_event_type='returned_to_sender' then 'return_to_sender'
  when p_event_type='delivered' then 'carrier_delivered' end;
 v_key:=md5(p_workspace_id||':'||p_provider_event_id)::uuid;
 insert into public.sales_fulfilment_tracking_events(workspace_id,fulfilment_id,event_type,event_source,
  event_at,location,description,provider_event_id,idempotency_key,request_fingerprint,created_by)
 values(p_workspace_id,p_fulfilment_id,p_event_type,'provider',p_event_at,
  nullif(btrim(p_location),''),nullif(btrim(p_description),''),p_provider_event_id,v_key,v_fingerprint,null)
 returning id into v_id;
 update public.sales_fulfilments set delivery_state=v_state,updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload,occurred_at)
 values(p_workspace_id,case when p_event_type='delivery_failed' then 'sales.delivery_failed'
  when p_event_type='returned_to_sender' then 'sales.return_to_sender' else 'sales.fulfilment_tracking_changed' end,
  'sales_fulfilment',p_fulfilment_id::text,'carrier-event:'||p_workspace_id||':'||p_provider_event_id,
  jsonb_build_object('tracking_event_id',v_id,'provider_event_id',p_provider_event_id,
   'event_type',p_event_type,'delivery_state',v_state),p_event_at)
 on conflict(dedupe_key) do nothing;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,null,'fulfilment.carrier_event_received','sales_fulfilment',p_fulfilment_id::text,
  jsonb_build_object('tracking_event_id',v_id,'provider_event_id',p_provider_event_id,
   'event_type',p_event_type,'payload_sha256',p_payload_sha256));
 return jsonb_build_object('ok',true,'event_id',v_id,'delivery_state',v_state);
end;
$function$;

revoke all on function public.main_workspace_create_webhook_subscription(text,uuid,text,text,text[]) from public,anon;
grant execute on function public.main_workspace_create_webhook_subscription(text,uuid,text,text,text[]) to authenticated;
revoke all on function public.service_record_carrier_tracking_event(text,uuid,uuid,text,text,text,text,timestamptz,text,text,text) from public,anon,authenticated;
grant execute on function public.service_record_carrier_tracking_event(text,uuid,uuid,text,text,text,text,timestamptz,text,text,text) to service_role;

commit;
