-- Supplier payout destination changes use opaque vault/provider references, step-up
-- authentication and an independent second administrator approval.
begin;
create table if not exists global.supplier_payment_destination_requests (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,supplier_id uuid not null,
 provider_code text not null check(provider_code ~ '^[a-z][a-z0-9_-]{1,31}$'),
 destination_ref text not null check(destination_ref ~ '^(vault|provider):[A-Za-z0-9._:/-]{8,240}$'),
 masked_account text not null check(masked_account ~ '^[*xX]{2,}[0-9]{2,6}$'),
 bank_name text not null check(length(btrim(bank_name)) between 1 and 120),
 country_code text not null check(country_code in ('IN','US','GB','AE','CA','AU','SG')),
 currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 request_fingerprint text not null check(request_fingerprint ~ '^[0-9a-f]{32}$'),
 idempotency_key uuid not null,status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled')),
 requested_by uuid not null references auth.users(id) on delete restrict,requested_at timestamptz not null default now(),
 decided_by uuid references auth.users(id) on delete restrict,decided_at timestamptz,decision_reason text,
 unique(workspace_id,id),unique(workspace_id,idempotency_key),
 foreign key(workspace_id,supplier_id) references global.suppliers(workspace_id,id) on delete restrict,
 check(decision_reason is null or length(decision_reason)<=1000)
);
create unique index if not exists global_supplier_one_pending_destination_change_uidx
 on global.supplier_payment_destination_requests(workspace_id,supplier_id) where status='pending';

create table if not exists global.supplier_payment_destinations (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,supplier_id uuid not null,source_request_id uuid not null,
 provider_code text not null,destination_ref text not null check(destination_ref ~ '^(vault|provider):[A-Za-z0-9._:/-]{8,240}$'),
 masked_account text not null check(masked_account ~ '^[*xX]{2,}[0-9]{2,6}$'),
 bank_name text not null,country_code text not null check(country_code in ('IN','US','GB','AE','CA','AU','SG')),
 currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 status text not null default 'active' check(status in ('active','revoked')),
 approved_by uuid not null references auth.users(id) on delete restrict,approved_at timestamptz not null default now(),revoked_at timestamptz,
 unique(workspace_id,id),unique(workspace_id,source_request_id),
 foreign key(workspace_id,supplier_id) references global.suppliers(workspace_id,id) on delete restrict,
 foreign key(workspace_id,source_request_id) references global.supplier_payment_destination_requests(workspace_id,id) on delete restrict
);
create unique index if not exists global_supplier_one_active_destination_uidx
 on global.supplier_payment_destinations(workspace_id,supplier_id) where status='active';
create index if not exists global_supplier_payment_destination_lookup_idx
 on global.supplier_payment_destinations(workspace_id,supplier_id,approved_at desc);
alter table global.supplier_payment_destination_requests enable row level security;
alter table global.supplier_payment_destinations enable row level security;
revoke all on global.supplier_payment_destination_requests,global.supplier_payment_destinations from public,anon,authenticated;
grant all on global.supplier_payment_destination_requests,global.supplier_payment_destinations to service_role;

create or replace function public.global_request_supplier_payment_destination(
 p_workspace_id uuid,p_supplier_id uuid,p_provider_code text,p_destination_ref text,
 p_masked_account text,p_bank_name text,p_country_code text,p_currency_code text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global,auth
as $$
declare v_user uuid:=auth.uid();v_role text;v_fp text;v_existing global.supplier_payment_destination_requests%rowtype;v_id uuid;
begin
 if v_user is null or p_workspace_id is null or p_supplier_id is null or p_idempotency_key is null
  or coalesce(auth.jwt()->>'aal','aal1')<>'aal2' then
  return jsonb_build_object('ok',false,'reason','step_up_authentication_required');
 end if;
 select role into v_role from global.workspace_members where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if not exists(select 1 from global.suppliers where workspace_id=p_workspace_id and id=p_supplier_id) then
  return jsonb_build_object('ok',false,'reason','supplier_not_found');
 end if;
 if p_provider_code is null or p_provider_code !~ '^[a-z][a-z0-9_-]{1,31}$'
  or p_destination_ref is null or p_destination_ref !~ '^(vault|provider):[A-Za-z0-9._:/-]{8,240}$'
  or p_masked_account is null or p_masked_account !~ '^[*xX]{2,}[0-9]{2,6}$'
  or p_bank_name is null or length(btrim(p_bank_name)) not between 1 and 120
  or p_country_code is null or p_country_code not in ('IN','US','GB','AE','CA','AU','SG')
  or p_currency_code is null or p_currency_code !~ '^[A-Z]{3}$' then
  return jsonb_build_object('ok',false,'reason','invalid_payment_destination');
 end if;
 v_fp:=md5(jsonb_build_object('supplier_id',p_supplier_id,'provider_code',p_provider_code,
  'destination_ref',p_destination_ref,'masked_account',p_masked_account,'bank_name',p_bank_name,
  'country_code',p_country_code,'currency_code',p_currency_code)::text);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':supplier-destination:'||p_supplier_id::text,0));
 select * into v_existing from global.supplier_payment_destination_requests
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key for update;
 if found then
  if v_existing.request_fingerprint<>v_fp then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
  return jsonb_build_object('ok',true,'duplicate',true,'request_id',v_existing.id,'status',v_existing.status);
 end if;
 if exists(select 1 from global.supplier_payment_destination_requests
  where workspace_id=p_workspace_id and supplier_id=p_supplier_id and status='pending') then
  return jsonb_build_object('ok',false,'reason','destination_change_already_pending');
 end if;
 insert into global.supplier_payment_destination_requests(workspace_id,supplier_id,provider_code,destination_ref,
  masked_account,bank_name,country_code,currency_code,request_fingerprint,idempotency_key,requested_by)
 values(p_workspace_id,p_supplier_id,p_provider_code,p_destination_ref,p_masked_account,btrim(p_bank_name),
  p_country_code,p_currency_code,v_fp,p_idempotency_key,v_user) returning id into v_id;
 insert into global.audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'supplier.payment_destination.requested','supplier',p_supplier_id::text,
  jsonb_build_object('request_id',v_id,'masked_account',p_masked_account,'bank_name',btrim(p_bank_name),'country_code',p_country_code,'currency_code',p_currency_code));
 return jsonb_build_object('ok',true,'duplicate',false,'request_id',v_id,'status','pending');
end;
$$;

create or replace function public.global_decide_supplier_payment_destination(
 p_workspace_id uuid,p_request_id uuid,p_decision text,p_reason text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global,auth
as $$
declare v_user uuid:=auth.uid();v_role text;v_request global.supplier_payment_destination_requests%rowtype;v_destination_id uuid;
begin
 if v_user is null or p_workspace_id is null or p_request_id is null or p_decision is null
  or p_decision not in ('approve','reject') or p_reason is null
  or length(btrim(p_reason)) not between 10 and 1000
  or coalesce(auth.jwt()->>'aal','aal1')<>'aal2' then
  return jsonb_build_object('ok',false,'reason','step_up_authentication_and_reason_required');
 end if;
 select role into v_role from global.workspace_members where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_request from global.supplier_payment_destination_requests
  where workspace_id=p_workspace_id and id=p_request_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','request_not_found'); end if;
 if v_request.status<>'pending' then return jsonb_build_object('ok',false,'reason','request_not_pending'); end if;
 if v_request.requested_by=v_user then return jsonb_build_object('ok',false,'reason','independent_approver_required'); end if;
 if p_decision='approve' then
  update global.supplier_payment_destinations set status='revoked',revoked_at=now()
   where workspace_id=p_workspace_id and supplier_id=v_request.supplier_id and status='active';
  insert into global.supplier_payment_destinations(workspace_id,supplier_id,source_request_id,provider_code,
   destination_ref,masked_account,bank_name,country_code,currency_code,approved_by)
  values(p_workspace_id,v_request.supplier_id,v_request.id,v_request.provider_code,v_request.destination_ref,
   v_request.masked_account,v_request.bank_name,v_request.country_code,v_request.currency_code,v_user)
  returning id into v_destination_id;
  update global.supplier_payment_destination_requests set status='approved',decided_by=v_user,
   decided_at=now(),decision_reason=btrim(p_reason) where workspace_id=p_workspace_id and id=p_request_id;
 else
  update global.supplier_payment_destination_requests set status='rejected',decided_by=v_user,
   decided_at=now(),decision_reason=btrim(p_reason) where workspace_id=p_workspace_id and id=p_request_id;
 end if;
 insert into global.audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'supplier.payment_destination.'||p_decision,'supplier',v_request.supplier_id::text,
  jsonb_build_object('request_id',p_request_id,'destination_id',v_destination_id,'requester_id',v_request.requested_by,'reason',btrim(p_reason)));
 return jsonb_build_object('ok',true,'decision',p_decision,'destination_id',v_destination_id);
end;
$$;

create or replace function public.global_resolve_supplier_payment_destination(
 p_user_id uuid,p_workspace_id uuid,p_supplier_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_role text;v_destination global.supplier_payment_destinations%rowtype;
begin
 if p_user_id is null or p_workspace_id is null or p_supplier_id is null then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 select role into v_role from global.workspace_members where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','accountant') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_destination from global.supplier_payment_destinations
  where workspace_id=p_workspace_id and supplier_id=p_supplier_id and status='active'
  order by approved_at desc limit 1;
 if not found then return jsonb_build_object('ok',false,'reason','approved_destination_not_found'); end if;
 return jsonb_build_object('ok',true,'provider_code',v_destination.provider_code,
  'destination_ref',v_destination.destination_ref,'masked_account',v_destination.masked_account,
  'bank_name',v_destination.bank_name,'country_code',v_destination.country_code,
  'currency_code',v_destination.currency_code,'approved_at',v_destination.approved_at);
end;
$$;
revoke all on function public.global_request_supplier_payment_destination(uuid,uuid,text,text,text,text,text,text,uuid) from public,anon;
revoke all on function public.global_decide_supplier_payment_destination(uuid,uuid,text,text) from public,anon;
revoke all on function public.global_resolve_supplier_payment_destination(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_request_supplier_payment_destination(uuid,uuid,text,text,text,text,text,text,uuid) to authenticated;
grant execute on function public.global_decide_supplier_payment_destination(uuid,uuid,text,text) to authenticated;
grant execute on function public.global_resolve_supplier_payment_destination(uuid,uuid,uuid) to service_role;
comment on table global.supplier_payment_destinations is 'Only approved opaque vault/provider destination references are active; raw bank account numbers are not stored.';
comment on table global.supplier_payment_destination_requests is 'Supplier payout destination changes require AAL2 step-up and a different owner/admin approver.';
commit;
