-- Part 15: carrier references, shipment tracking events and delivery exception states.
begin;

alter table public.sales_fulfilments
  add column if not exists carrier_code text,
  add column if not exists carrier_name text,
  add column if not exists service_level text,
  add column if not exists tracking_number text,
  add column if not exists tracking_url text,
  add column if not exists shipping_label_url text,
  add column if not exists delivery_state text not null default 'not_started'
    check (delivery_state in ('not_started','in_transit','out_for_delivery','delivery_failed','return_to_sender','carrier_delivered','delivered'));

create index if not exists sales_fulfilments_tracking_lookup_idx
  on public.sales_fulfilments(workspace_id,tracking_number)
  where tracking_number is not null;

create table if not exists public.sales_fulfilment_tracking_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  fulfilment_id uuid not null,
  event_type text not null check (event_type in ('picked_up','in_transit','out_for_delivery','delivery_failed','returned_to_sender','delivered')),
  event_source text not null default 'manual' check (event_source in ('manual','provider')),
  event_at timestamptz not null,
  location text,
  description text,
  provider_event_id text,
  idempotency_key uuid not null,
  request_fingerprint text not null,
  created_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (workspace_id,fulfilment_id) references public.sales_fulfilments(workspace_id,id) on delete cascade,
  unique (workspace_id,id),
  unique (workspace_id,idempotency_key)
);
create unique index if not exists sales_fulfilment_tracking_provider_event_uidx
  on public.sales_fulfilment_tracking_events(workspace_id,provider_event_id)
  where provider_event_id is not null;
create index if not exists sales_fulfilment_tracking_events_timeline_idx
  on public.sales_fulfilment_tracking_events(workspace_id,fulfilment_id,event_at desc,id desc);

alter table public.sales_fulfilment_tracking_events enable row level security;
revoke all on public.sales_fulfilment_tracking_events from public,anon,authenticated;
grant all on public.sales_fulfilment_tracking_events to service_role;
drop policy if exists sales_fulfilment_tracking_events_deny_client on public.sales_fulfilment_tracking_events;
create policy sales_fulfilment_tracking_events_deny_client on public.sales_fulfilment_tracking_events
  for all to anon,authenticated using (false) with check (false);

create or replace function public.main_workspace_set_fulfilment_carrier(
 p_workspace_id text,p_fulfilment_id uuid,p_carrier_code text,p_carrier_name text,
 p_service_level text,p_tracking_number text,p_tracking_url text,p_shipping_label_url text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_status text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if nullif(btrim(p_carrier_name),'') is null or length(p_carrier_name)>120
   or length(coalesce(p_carrier_code,''))>40 or length(coalesce(p_service_level,''))>80
   or length(coalesce(p_tracking_number,''))>120
   or (p_tracking_url is not null and (length(p_tracking_url)>1000 or p_tracking_url !~ '^https://'))
   or (p_shipping_label_url is not null and (length(p_shipping_label_url)>1000 or p_shipping_label_url !~ '^https://')) then
   return jsonb_build_object('ok',false,'reason','invalid_carrier_details');
 end if;
 select status into v_status from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','fulfilment_not_found'); end if;
 if v_status in ('closed','cancelled') then return jsonb_build_object('ok',false,'reason','fulfilment_closed'); end if;
 update public.sales_fulfilments set carrier_code=nullif(btrim(p_carrier_code),''),
   carrier_name=btrim(p_carrier_name),service_level=nullif(btrim(p_service_level),''),
   tracking_number=nullif(btrim(p_tracking_number),''),tracking_url=nullif(btrim(p_tracking_url),''),
   shipping_label_url=nullif(btrim(p_shipping_label_url),''),updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.carrier_updated','sales_fulfilment',p_fulfilment_id::text,
   jsonb_build_object('carrier_code',p_carrier_code,'carrier_name',p_carrier_name,
     'service_level',p_service_level,'tracking_number',p_tracking_number,
     'has_tracking_url',p_tracking_url is not null,'has_shipping_label',p_shipping_label_url is not null));
 return jsonb_build_object('ok',true);
end;
$function$;

create or replace function public.main_workspace_record_fulfilment_tracking_event(
 p_workspace_id text,p_fulfilment_id uuid,p_event_type text,p_event_at timestamptz,
 p_location text,p_description text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_fulfilment public.sales_fulfilments%rowtype;
 v_fingerprint text;v_existing public.sales_fulfilment_tracking_events%rowtype;v_event_id uuid;
 v_delivery_state text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_event_type not in ('picked_up','in_transit','out_for_delivery','delivery_failed','returned_to_sender','delivered')
   or p_event_at is null or p_event_at>now()+interval '1 day'
   or length(coalesce(p_location,''))>160 or length(coalesce(p_description,''))>1000
   or p_idempotency_key is null then
   return jsonb_build_object('ok',false,'reason','invalid_tracking_event');
 end if;
 select * into v_fulfilment from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','fulfilment_not_found'); end if;
 if v_fulfilment.status in ('closed','cancelled') then return jsonb_build_object('ok',false,'reason','fulfilment_closed'); end if;
 if v_fulfilment.carrier_name is null or v_fulfilment.tracking_number is null then
   return jsonb_build_object('ok',false,'reason','carrier_tracking_required');
 end if;
 v_fingerprint:=md5(jsonb_build_object('fulfilment_id',p_fulfilment_id,'event_type',p_event_type,
   'event_at',p_event_at,'location',p_location,'description',p_description)::text);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':fulfilment-tracking:'||p_idempotency_key::text,0));
 select * into v_existing from public.sales_fulfilment_tracking_events
 where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key for update;
 if found then
   if v_existing.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
   return jsonb_build_object('ok',true,'duplicate',true,'event_id',v_existing.id);
 end if;
 v_delivery_state:=case
   when p_event_type in ('picked_up','in_transit') then 'in_transit'
   when p_event_type='out_for_delivery' then 'out_for_delivery'
   when p_event_type='delivery_failed' then 'delivery_failed'
   when p_event_type='returned_to_sender' then 'return_to_sender'
   when p_event_type='delivered' then 'carrier_delivered'
 end;
 insert into public.sales_fulfilment_tracking_events(workspace_id,fulfilment_id,event_type,event_source,
   event_at,location,description,idempotency_key,request_fingerprint,created_by)
 values(p_workspace_id,p_fulfilment_id,p_event_type,'manual',p_event_at,
   nullif(btrim(p_location),''),nullif(btrim(p_description),''),p_idempotency_key,v_fingerprint,v_user)
 returning id into v_event_id;
 update public.sales_fulfilments set delivery_state=v_delivery_state,updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.tracking_event_recorded','sales_fulfilment',p_fulfilment_id::text,
   jsonb_build_object('event_id',v_event_id,'event_type',p_event_type,'delivery_state',v_delivery_state));
 return jsonb_build_object('ok',true,'event_id',v_event_id,'delivery_state',v_delivery_state);
end;
$function$;

create or replace function public.main_workspace_sync_fulfilment_delivery_state()
returns trigger language plpgsql set search_path=pg_catalog,public
as $function$
begin
 if new.status='delivered' then new.delivery_state:='delivered'; end if;
 return new;
end;
$function$;
drop trigger if exists sales_fulfilments_sync_delivery_state on public.sales_fulfilments;
create trigger sales_fulfilments_sync_delivery_state
before update of status on public.sales_fulfilments
for each row execute function public.main_workspace_sync_fulfilment_delivery_state();

alter function public.main_workspace_list_fulfilments(text)
  rename to main_workspace_list_fulfilments_legacy;

create function public.main_workspace_list_fulfilments(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_result jsonb;v_record jsonb;v_records jsonb:='[]'::jsonb;
 v_id uuid;v_carrier jsonb;v_events jsonb;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 v_result:=public.main_workspace_list_fulfilments_legacy(p_workspace_id);
 if coalesce((v_result->>'ok')::boolean,false) is not true then return v_result; end if;
 for v_record in select value from jsonb_array_elements(coalesce(v_result->'fulfilments','[]'::jsonb)) loop
   v_id:=(v_record->>'id')::uuid;
   select jsonb_build_object('carrier_code',f.carrier_code,'carrier_name',f.carrier_name,
     'service_level',f.service_level,'tracking_number',f.tracking_number,'tracking_url',f.tracking_url,
     'shipping_label_url',f.shipping_label_url,'delivery_state',f.delivery_state)
   into v_carrier from public.sales_fulfilments f where f.workspace_id=p_workspace_id and f.id=v_id;
   select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'event_type',e.event_type,
     'event_at',e.event_at,'location',e.location,'description',e.description,'event_source',e.event_source)
     order by e.event_at desc,e.id desc),'[]'::jsonb)
   into v_events from public.sales_fulfilment_tracking_events e
   where e.workspace_id=p_workspace_id and e.fulfilment_id=v_id;
   v_record:=v_record||coalesce(v_carrier,'{}'::jsonb);
   v_record:=jsonb_set(v_record,'{tracking_events}',coalesce(v_events,'[]'::jsonb),true);
   v_records:=v_records||jsonb_build_array(v_record);
 end loop;
 return jsonb_set(v_result,'{fulfilments}',v_records,true);
end;
$function$;

revoke all on function public.main_workspace_set_fulfilment_carrier(text,uuid,text,text,text,text,text,text) from public,anon;
revoke all on function public.main_workspace_record_fulfilment_tracking_event(text,uuid,text,timestamptz,text,text,uuid) from public,anon;
revoke all on function public.main_workspace_list_fulfilments_legacy(text) from public,anon,authenticated;
revoke all on function public.main_workspace_list_fulfilments(text) from public,anon;
grant execute on function public.main_workspace_set_fulfilment_carrier(text,uuid,text,text,text,text,text,text) to authenticated;
grant execute on function public.main_workspace_record_fulfilment_tracking_event(text,uuid,text,timestamptz,text,text,uuid) to authenticated;
grant execute on function public.main_workspace_list_fulfilments(text) to authenticated;

commit;
