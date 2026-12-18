-- Part 17: country/network e-invoicing metadata and auditable provider submission lifecycle.
-- Tax Engine outputs remain read-only; this migration adds no tax calculation logic.
begin;

alter table public.workspace_einvoice_records
  add column if not exists country_code text,
  add column if not exists network_code text,
  add column if not exists document_type text not null default 'invoice',
  add column if not exists provider_submission_id text,
  add column if not exists submitted_at timestamptz,
  add column if not exists rejected_at timestamptz,
  add column if not exists retry_after timestamptz,
  add column if not exists signed_archive_path text,
  add column if not exists content_sha256 text,
  add column if not exists submission_attempts integer not null default 0;
alter table public.workspace_einvoice_records drop constraint if exists workspace_einvoice_records_status_check;
alter table public.workspace_einvoice_records add constraint workspace_einvoice_records_status_check
  check (status in ('draft','ready','submitted','acknowledged','rejected','failed','cancelled'));
alter table public.workspace_einvoice_records add constraint workspace_einvoice_records_country_code_check
  check (country_code is null or country_code ~ '^[A-Z]{2}$');
alter table public.workspace_einvoice_records add constraint workspace_einvoice_records_content_sha256_check
  check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$');
create index if not exists workspace_einvoice_records_status_idx
  on public.workspace_einvoice_records(workspace_id,status,retry_after,updated_at desc);

create table if not exists public.workspace_einvoice_provider_configs (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 country_code text not null check (country_code ~ '^[A-Z]{2}$'),
 network_code text not null check (network_code in ('peppol','gsp','national','custom')),
 provider_code text not null check (length(btrim(provider_code)) between 2 and 80),
 environment text not null check (environment in ('sandbox','production')),
 endpoint_url text not null check (endpoint_url ~ '^https://'),
 credential_secret_reference text not null check (length(btrim(credential_secret_reference)) between 3 and 160),
 is_active boolean not null default true,
 created_by uuid not null references auth.users(id) on delete restrict,
 updated_at timestamptz not null default now(),
 unique(workspace_id,country_code,network_code,provider_code,environment)
);
create table if not exists public.workspace_einvoice_submission_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 einvoice_record_id uuid not null references public.workspace_einvoice_records(id) on delete cascade,
 event_type text not null check (event_type in ('prepared','submitted','acknowledged','rejected','failed','retry_scheduled','archive_saved')),
 provider_code text,
 provider_event_id text,
 response_metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(response_metadata)='object'),
 validation_errors jsonb not null default '[]'::jsonb check (jsonb_typeof(validation_errors)='array'),
 content_sha256 text,
 created_at timestamptz not null default now(),
 created_by uuid references auth.users(id) on delete set null
);
create index if not exists workspace_einvoice_events_timeline_idx
 on public.workspace_einvoice_submission_events(workspace_id,einvoice_record_id,created_at desc);

alter table public.workspace_einvoice_provider_configs enable row level security;
alter table public.workspace_einvoice_submission_events enable row level security;
revoke all on public.workspace_einvoice_provider_configs,public.workspace_einvoice_submission_events from public,anon,authenticated;
grant all on public.workspace_einvoice_provider_configs,public.workspace_einvoice_submission_events to service_role;
drop policy if exists workspace_einvoice_provider_configs_deny_client on public.workspace_einvoice_provider_configs;
create policy workspace_einvoice_provider_configs_deny_client on public.workspace_einvoice_provider_configs
 for all to anon,authenticated using(false) with check(false);
drop policy if exists workspace_einvoice_submission_events_deny_client on public.workspace_einvoice_submission_events;
create policy workspace_einvoice_submission_events_deny_client on public.workspace_einvoice_submission_events
 for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_set_einvoice_provider_config(
 p_workspace_id text,p_country_code text,p_network_code text,p_provider_code text,
 p_environment text,p_endpoint_url text,p_credential_secret_reference text,p_is_active boolean
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_country_code !~ '^[A-Z]{2}$' or p_network_code not in ('peppol','gsp','national','custom')
   or length(btrim(coalesce(p_provider_code,''))) not between 2 and 80
   or p_environment not in ('sandbox','production') or p_endpoint_url !~ '^https://'
   or length(p_endpoint_url)>1000 or length(btrim(coalesce(p_credential_secret_reference,''))) not between 3 and 160
   or p_is_active is null then
   return jsonb_build_object('ok',false,'reason','invalid_einvoice_provider_config');
 end if;
 insert into public.workspace_einvoice_provider_configs(workspace_id,country_code,network_code,provider_code,
   environment,endpoint_url,credential_secret_reference,is_active,created_by,updated_at)
 values(p_workspace_id,p_country_code,p_network_code,btrim(p_provider_code),p_environment,p_endpoint_url,
   btrim(p_credential_secret_reference),p_is_active,v_user,now())
 on conflict(workspace_id,country_code,network_code,provider_code,environment) do update set
   endpoint_url=excluded.endpoint_url,credential_secret_reference=excluded.credential_secret_reference,
   is_active=excluded.is_active,updated_at=now()
 returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'einvoice.provider_config_updated','einvoice_provider_config',v_id::text,
   jsonb_build_object('country_code',p_country_code,'network_code',p_network_code,'provider_code',p_provider_code,
     'environment',p_environment,'is_active',p_is_active));
 return jsonb_build_object('ok',true,'provider_config_id',v_id);
end;
$function$;

create or replace function public.main_workspace_list_einvoice_records(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'invoice_id',r.invoice_id,'invoice_number',r.invoice_number,
   'status',r.status,'country_code',r.country_code,'network_code',r.network_code,'provider',r.provider,
   'provider_submission_id',r.provider_submission_id,'submitted_at',r.submitted_at,'rejected_at',r.rejected_at,
   'retry_after',r.retry_after,'submission_attempts',r.submission_attempts,'signed_archive_path',r.signed_archive_path,
   'content_sha256',r.content_sha256,'validation_errors',r.validation_errors,
   'events',(select coalesce(jsonb_agg(jsonb_build_object('event_type',e.event_type,'created_at',e.created_at,
     'response_metadata',e.response_metadata,'validation_errors',e.validation_errors)
     order by e.created_at desc),'[]'::jsonb) from public.workspace_einvoice_submission_events e
     where e.workspace_id=r.workspace_id and e.einvoice_record_id=r.id)
 ) order by r.created_at desc),'[]'::jsonb) into v_rows
 from public.workspace_einvoice_records r where r.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'records',v_rows);
end;
$function$;

create or replace function public.service_record_workspace_einvoice_provider_result(
 p_workspace_id text,p_record_id uuid,p_status text,p_provider_submission_id text,
 p_response_metadata jsonb,p_validation_errors jsonb,p_signed_archive_path text,p_content_sha256 text,
 p_irn text,p_acknowledgement_number text,p_acknowledgement_date timestamptz,p_signed_invoice jsonb,p_signed_qr_code text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_record public.workspace_einvoice_records%rowtype;v_event text;
begin
 if p_status not in ('submitted','acknowledged','rejected','failed')
   or jsonb_typeof(coalesce(p_response_metadata,'{}'::jsonb))<>'object'
   or jsonb_typeof(coalesce(p_validation_errors,'[]'::jsonb))<>'array'
   or (p_content_sha256 is not null and p_content_sha256 !~ '^[0-9a-f]{64}$')
   or (p_signed_archive_path is not null and length(p_signed_archive_path)>500)
   or (p_signed_invoice is not null and jsonb_typeof(p_signed_invoice)<>'object')
   or (p_status='acknowledged' and (
     nullif(btrim(coalesce(p_irn,'')),'') is null
     or nullif(btrim(coalesce(p_acknowledgement_number,'')),'') is null
     or p_acknowledgement_date is null
   )) then
   return jsonb_build_object('ok',false,'reason','invalid_provider_result');
 end if;
 select * into v_record from public.workspace_einvoice_records
 where workspace_id=p_workspace_id and id=p_record_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','einvoice_record_not_found'); end if;
 if v_record.status in ('acknowledged','cancelled') then
   return jsonb_build_object('ok',false,'reason','einvoice_record_final');
 end if;
 update public.workspace_einvoice_records set status=p_status,
   provider_submission_id=coalesce(p_provider_submission_id,provider_submission_id),
   response_metadata=coalesce(p_response_metadata,'{}'::jsonb),
   validation_errors=coalesce(p_validation_errors,'[]'::jsonb),
   submitted_at=case when p_status='submitted' then coalesce(submitted_at,now()) else submitted_at end,
   rejected_at=case when p_status='rejected' then now() else null end,
   signed_archive_path=coalesce(p_signed_archive_path,signed_archive_path),
   content_sha256=coalesce(p_content_sha256,content_sha256),irn=coalesce(p_irn,irn),
   acknowledgement_number=coalesce(p_acknowledgement_number,acknowledgement_number),
   acknowledgement_date=coalesce(p_acknowledgement_date,acknowledgement_date),
   signed_invoice=coalesce(p_signed_invoice,signed_invoice),signed_qr_code=coalesce(p_signed_qr_code,signed_qr_code),
   submission_attempts=submission_attempts+case when p_status in ('submitted','failed') then 1 else 0 end,
   updated_by=null,updated_at=now()
 where workspace_id=p_workspace_id and id=p_record_id;
 v_event:=case p_status when 'submitted' then 'submitted' when 'acknowledged' then 'acknowledged'
   when 'rejected' then 'rejected' else 'failed' end;
 insert into public.workspace_einvoice_submission_events(workspace_id,einvoice_record_id,event_type,
   provider_code,provider_event_id,response_metadata,validation_errors,content_sha256)
 values(p_workspace_id,p_record_id,v_event,v_record.provider,p_provider_submission_id,
   coalesce(p_response_metadata,'{}'::jsonb),coalesce(p_validation_errors,'[]'::jsonb),p_content_sha256);
 return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

revoke all on function public.main_workspace_set_einvoice_provider_config(text,text,text,text,text,text,text,boolean) from public,anon;
revoke all on function public.main_workspace_list_einvoice_records(text) from public,anon;
revoke all on function public.service_record_workspace_einvoice_provider_result(text,uuid,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.main_workspace_set_einvoice_provider_config(text,text,text,text,text,text,text,boolean) to authenticated;
grant execute on function public.main_workspace_list_einvoice_records(text) to authenticated;
grant execute on function public.service_record_workspace_einvoice_provider_result(text,uuid,text,text,jsonb,jsonb,text,text,text,text,timestamptz,jsonb,text) to service_role;

commit;
)
   or (p_signed_archive_path is not null and length(p_signed_archive_path)>500)
   or (p_signed_invoice is not null and jsonb_typeof(p_signed_invoice)<>'object')
   or (p_status='acknowledged' and (nullif(btrim(coalesce(p_irn,'')),'') is null
     or nullif(btrim(coalesce(p_acknowledgement_number,'')),'') is null or p_acknowledgement_date is null)) then
   return jsonb_build_object('ok',false,'reason','invalid_provider_result');
 end if;
 select * into v_record from public.workspace_einvoice_records
 where workspace_id=p_workspace_id and id=p_record_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','einvoice_record_not_found'); end if;
 if v_record.status in ('acknowledged','cancelled') then
   return jsonb_build_object('ok',false,'reason','einvoice_record_final');
 end if;
 update public.workspace_einvoice_records set status=p_status,
   provider_submission_id=coalesce(p_provider_submission_id,provider_submission_id),
   response_metadata=coalesce(p_response_metadata,'{}'::jsonb),
   validation_errors=coalesce(p_validation_errors,'[]'::jsonb),
   submitted_at=case when p_status='submitted' then coalesce(submitted_at,now()) else submitted_at end,
   rejected_at=case when p_status='rejected' then now() else null end,
   signed_archive_path=coalesce(p_signed_archive_path,signed_archive_path),
   content_sha256=coalesce(p_content_sha256,content_sha256),
   submission_attempts=submission_attempts+case when p_status in ('submitted','failed') then 1 else 0 end,
   updated_by=null,updated_at=now()
 where workspace_id=p_workspace_id and id=p_record_id;
 v_event:=case p_status when 'submitted' then 'submitted' when 'acknowledged' then 'acknowledged'
   when 'rejected' then 'rejected' else 'failed' end;
 insert into public.workspace_einvoice_submission_events(workspace_id,einvoice_record_id,event_type,
   provider_code,provider_event_id,response_metadata,validation_errors,content_sha256)
 values(p_workspace_id,p_record_id,v_event,v_record.provider,p_provider_submission_id,
   coalesce(p_response_metadata,'{}'::jsonb),coalesce(p_validation_errors,'[]'::jsonb),p_content_sha256);
 return jsonb_build_object('ok',true,'status',p_status);
end;
$function$;

revoke all on function public.main_workspace_set_einvoice_provider_config(text,text,text,text,text,text,text,boolean) from public,anon;
revoke all on function public.main_workspace_list_einvoice_records(text) from public,anon;
revoke all on function public.service_record_workspace_einvoice_provider_result(text,uuid,text,text,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_set_einvoice_provider_config(text,text,text,text,text,text,text,boolean) to authenticated;
grant execute on function public.main_workspace_list_einvoice_records(text) to authenticated;
grant execute on function public.service_record_workspace_einvoice_provider_result(text,uuid,text,text,jsonb,jsonb,text,text) to service_role;

commit;
