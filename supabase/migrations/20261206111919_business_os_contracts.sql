begin;

alter table public.workspace_settings add column business_os_contracts_enabled boolean not null default true;
create table public.workspace_contract_templates (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 country_code text not null,
 title text not null check(length(btrim(title)) between 1 and 180),
 body text not null check(length(btrim(body)) between 1 and 32000),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
 unique(workspace_id,id)
);
create index workspace_contract_templates_title on public.workspace_contract_templates(workspace_id,title) where deleted_at is null;
create table public.workspace_contracts (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 country_code text not null, title text not null check(length(btrim(title)) between 1 and 180),
 template_id uuid, source_type text check(source_type in ('invoice','quotation')), source_id uuid,
 renewal_on date, created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
 unique(workspace_id,id), check ((source_type is null)=(source_id is null)),
 foreign key(workspace_id,template_id) references public.workspace_contract_templates(workspace_id,id)
);
create index workspace_contracts_renewal on public.workspace_contracts(workspace_id,renewal_on) where deleted_at is null;
create index workspace_contracts_source on public.workspace_contracts(workspace_id,source_type,source_id) where deleted_at is null;
create table public.workspace_contract_versions (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null, contract_id uuid not null, revision integer not null check(revision>0),
 title text not null, body text not null check(length(btrim(body)) between 1 and 32000),
 document_hash text not null check(document_hash ~ '^[0-9a-f]{64}$'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
 foreign key(workspace_id,contract_id) references public.workspace_contracts(workspace_id,id),
 unique(workspace_id,contract_id,id), unique(workspace_id,contract_id,revision)
);
create table public.workspace_contract_signature_requests (
 id uuid primary key default gen_random_uuid(), workspace_id text not null, contract_id uuid not null, version_id uuid not null,
 signer_email text not null check(length(signer_email) between 3 and 254), signer_name text not null check(length(btrim(signer_name)) between 2 and 160),
 document_hash text not null check(document_hash ~ '^[0-9a-f]{64}$'), approval_id uuid not null unique references public.workspace_approval_requests(id),
 token_hash text unique check(token_hash ~ '^[0-9a-f]{64}$'), expires_at timestamptz not null,
 status text not null default 'awaiting_approval' check(status in ('awaiting_approval','pending','signed')),
 signed_at timestamptz, signature_name text, signature_strokes jsonb, ip_hash text, user_agent text, certificate_document_id uuid,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
 foreign key(workspace_id,contract_id,version_id) references public.workspace_contract_versions(workspace_id,contract_id,id),
 foreign key(workspace_id,certificate_document_id) references public.workspace_documents(workspace_id,id),
 check(status <> 'signed' or (signed_at is not null and certificate_document_id is not null))
);
create index workspace_contract_requests_expiry on public.workspace_contract_signature_requests(workspace_id,status,expires_at) where deleted_at is null;

create function business_access.contract_permission(p_workspace text,p_permission text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and p_permission in ('document.read','document.upload','document.sign')
 and exists(select 1 from public.workspace_settings where workspace_id=p_workspace and business_os_contracts_enabled)
 and public.main_workspace_user_has_permission(p_workspace,auth.uid(),p_permission)
 and public.main_workspace_user_can_access_scope(p_workspace,auth.uid(),'workspace','*');
$$;
revoke all on function business_access.contract_permission(text,text) from public,anon,authenticated;
grant execute on function business_access.contract_permission(text,text) to authenticated;

do $$
declare tab text;
begin
 foreach tab in array array['workspace_contract_templates','workspace_contracts','workspace_contract_versions','workspace_contract_signature_requests'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('create policy contract_read on public.%I for select to authenticated using (deleted_at is null and business_access.contract_permission(workspace_id,''document.read''))',tab);
  execute format('revoke all on public.%I from anon,authenticated,public',tab);
  if tab <> 'workspace_contract_signature_requests' then execute format('grant select on public.%I to authenticated',tab); end if;
 end loop;
end;
$$;
grant select(id,workspace_id,contract_id,version_id,signer_name,signer_email,status,document_hash,expires_at,signed_at,certificate_document_id,created_at,created_by,updated_at,deleted_at)
 on public.workspace_contract_signature_requests to authenticated;

-- The request id supplied by the caller identifies the new template, contract or revision.
create function public.main_workspace_contract_draft(p_workspace text,p_action text,p_id uuid,p_values jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 v_user uuid:=auth.uid(); v_country text; v_title text:=btrim(p_values->>'title'); v_body text:=btrim(p_values->>'body');
 v_contract uuid; v_template uuid:=(p_values->>'template_id')::uuid; v_source uuid:=(p_values->>'source_id')::uuid;
 v_type text:=p_values->>'source_type'; v_renewal date:=(p_values->>'renewal_on')::date;
 v_revision integer; v_hash text; v_prior jsonb;
begin
 if not business_access.contract_permission(p_workspace,'document.upload') or not business_access.contract_permission(p_workspace,'document.read')
 then raise exception using errcode='42501',message='contract_access_denied'; end if;
 if p_action is null or p_action not in ('template','create','revise') or p_id is null or jsonb_typeof(p_values) is distinct from 'object' then raise exception 'invalid_draft'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select metadata->'input' into v_prior from public.workspace_audit_events where workspace_id=p_workspace and actor_id=v_user
 and entity_type='contract_draft' and entity_id=p_id::text and action='contract.'||p_action;
 v_hash:=encode(extensions.digest(p_values::text,'sha256'),'hex');
 if found then
  if v_prior is distinct from to_jsonb(v_hash) then raise exception 'draft_retry_changed'; end if;
  return jsonb_build_object('id',p_id,'ok',true);
 end if;
 select country_code into strict v_country from public.workspace_settings where workspace_id=p_workspace;
 if v_template is not null then
  select coalesce(v_body,body),coalesce(v_title,title) into strict v_body,v_title from public.workspace_contract_templates
   where workspace_id=p_workspace and id=v_template and deleted_at is null and country_code=v_country;
 end if;
 if p_action='template' then
  insert into public.workspace_contract_templates(id,workspace_id,country_code,title,body,created_by) values(p_id,p_workspace,v_country,v_title,v_body,v_user);
 else
  if p_action='create' then
   if v_type='invoice' and (not public.main_workspace_user_has_permission(p_workspace,v_user,'invoice.read') or not exists(select 1 from public.invoices where workspace_id=p_workspace and id=v_source))
    or v_type='quotation' and (not public.main_workspace_user_has_permission(p_workspace,v_user,'invoice.read') or not exists(select 1 from public.quotations where workspace_id=p_workspace and id=v_source))
   then raise exception 'source_unavailable'; end if;
   v_contract:=p_id;
   insert into public.workspace_contracts(id,workspace_id,country_code,title,template_id,source_type,source_id,renewal_on,created_by)
   values(v_contract,p_workspace,v_country,v_title,v_template,v_type,v_source,v_renewal,v_user);
  else
   select id,title into strict v_contract,v_title from public.workspace_contracts where workspace_id=p_workspace and id=(p_values->>'contract_id')::uuid and deleted_at is null for update;
  end if;
  select coalesce(max(revision),0)+1 into v_revision from public.workspace_contract_versions where workspace_id=p_workspace and contract_id=v_contract;
  insert into public.workspace_contract_versions(id,workspace_id,contract_id,revision,title,body,document_hash,created_by)
  values(p_id,p_workspace,v_contract,v_revision,v_title,v_body,encode(extensions.digest(jsonb_build_array(v_country,v_contract,v_revision,v_title,v_body)::text,'sha256'),'hex'),v_user);
  update public.workspace_contracts set updated_at=now() where workspace_id=p_workspace and id=v_contract;
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace,v_user,'contract.'||p_action,'contract_draft',p_id::text,jsonb_build_object('input',v_hash,'revision',v_revision));
 return jsonb_build_object('id',p_id,'ok',true);
end;
$$;
revoke all on function public.main_workspace_contract_draft(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_contract_draft(text,text,uuid,jsonb) to authenticated;
-- Extend the existing policy vocabulary while preserving every previously accepted action.
do $$
declare previous_check text;
begin
 select pg_get_expr(conbin,conrelid) into strict previous_check from pg_constraint
 where conrelid='public.workspace_approval_policies'::regclass and conname='workspace_approval_policies_action_type_check';
 alter table public.workspace_approval_policies drop constraint workspace_approval_policies_action_type_check;
 execute 'alter table public.workspace_approval_policies add constraint workspace_approval_policies_action_type_check check ('||previous_check||' or action_type=''contract.send'')';
end;
$$;

create function public.main_workspace_request_contract_signature(p_workspace text,p_id uuid,p_version uuid,p_name text,p_email text,p_days int)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 v_user uuid:=auth.uid(); v_version public.workspace_contract_versions%rowtype; v_request public.workspace_contract_signature_requests%rowtype;
 v_currency text; v_snapshot jsonb; v_approval jsonb; v_name text:=btrim(p_name); v_email text:=lower(btrim(p_email));
begin
 if not business_access.contract_permission(p_workspace,'document.sign') or not business_access.contract_permission(p_workspace,'document.read')
 or not public.main_workspace_user_has_permission(p_workspace,v_user,'approval.request') then raise exception using errcode='42501',message='contract_access_denied'; end if;
 if p_id is null or p_days is null or p_days not between 1 and 30 or length(v_name) not between 2 and 160 or v_name is null
 or v_email is null or length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'invalid_signer'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into v_request from public.workspace_contract_signature_requests where id=p_id and workspace_id=p_workspace and created_by=v_user;
 if found then
  if (p_version,v_name,v_email,p_days) is distinct from (v_request.version_id,v_request.signer_name,v_request.signer_email,extract(day from v_request.expires_at-v_request.created_at)::int)
  then raise exception 'signature_retry_changed'; end if;
  return jsonb_build_object('ok',true,'id',p_id,'approval_id',v_request.approval_id);
 end if;
 select v.* into strict v_version from public.workspace_contract_versions v join public.workspace_contracts c
 on (c.workspace_id,c.id)=(v.workspace_id,v.contract_id) where v.workspace_id=p_workspace and v.id=p_version and v.deleted_at is null and c.deleted_at is null;
 -- The default PDF font can faithfully render this range. Keep other scripts available for drafting.
 if concat(v_version.title,v_version.body,v_name,v_email) ~ '[^ -~[:space:]]' then
  raise exception 'Signing this script needs an embedded PDF font. Save the draft for review.';
 end if;
 select currency_code into strict v_currency from public.workspace_settings where workspace_id=p_workspace;
 -- First use creates the mandatory independent admin approval using the workspace's currency.
 insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,
 escalation_after_hours,escalation_role,prevent_self_approval,created_by,updated_by)
 values(p_workspace,'contract.send',true,0,v_currency,array['admin'::app_role],24,'admin',true,v_user,v_user)
 on conflict(workspace_id,action_type) do nothing;
 v_snapshot:=jsonb_build_object('request_id',p_id,'title',v_version.title,'revision',v_version.revision,'version_id',p_version,'document_hash',v_version.document_hash,
 'signer_name',v_name,'signer_email',v_email,'expires_at',now()+make_interval(days=>p_days));
 v_approval:=public.main_workspace_request_approval_v2(p_workspace,v_user,'contract.send','contract',v_version.contract_id::text,0,v_currency,v_snapshot,'{"document_type":"contract"}');
 if v_approval->>'ok' is distinct from 'true' then raise exception 'approval_required: %',v_approval->>'reason'; end if;
 insert into public.workspace_contract_signature_requests(id,workspace_id,contract_id,version_id,signer_email,signer_name,document_hash,approval_id,expires_at,created_by)
 values(p_id,p_workspace,v_version.contract_id,p_version,v_email,v_name,v_version.document_hash,(v_approval->>'request_id')::uuid,now()+make_interval(days=>p_days),v_user);
 return jsonb_build_object('ok',true,'id',p_id,'approval_id',v_approval->>'request_id');
end;
$$;
revoke all on function public.main_workspace_request_contract_signature(text,uuid,uuid,text,text,int) from public,anon,authenticated;
grant execute on function public.main_workspace_request_contract_signature(text,uuid,uuid,text,text,int) to authenticated;

create function public.main_workspace_release_contract_signature(p_workspace text,p_actor uuid,p_id uuid,p_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.workspace_contract_signature_requests%rowtype; a public.workspace_approval_requests%rowtype;
begin
 if not exists(select 1 from public.workspace_settings where workspace_id=p_workspace and business_os_contracts_enabled)
 or not public.main_workspace_user_can_access_scope(p_workspace,p_actor,'workspace','*')
 or not public.main_workspace_user_has_permission(p_workspace,p_actor,'document.sign')
 or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'contract_access_denied'; end if;
 select * into strict r from public.workspace_contract_signature_requests where id=p_id and workspace_id=p_workspace and created_by=p_actor
 and deleted_at is null and expires_at>now() for update;
 if r.status='pending' and r.token_hash=p_hash then return jsonb_build_object('ok',true,'id',r.id); end if;
 if r.status<>'awaiting_approval' then raise exception 'link_unavailable'; end if;
 select * into strict a from public.workspace_approval_requests where workspace_id=p_workspace and id=r.approval_id and action_type='contract.send'
 and entity_id=r.contract_id::text and requested_by=p_actor and status='approved' and consumed_at is null and stale_at is null and expires_at>now() for update;
 if a.approval_snapshot->>'request_id' is distinct from r.id::text or a.approval_snapshot->>'document_hash' is distinct from r.document_hash
 or a.approval_snapshot->>'version_id' is distinct from r.version_id::text or a.approval_snapshot->>'signer_email' is distinct from r.signer_email
 then raise exception 'signature_approval_mismatch'; end if;
 update public.workspace_approval_requests set consumed_at=now(),consumed_by=p_actor,updated_at=now() where id=a.id;
 update public.workspace_contract_signature_requests set token_hash=p_hash,status='pending',updated_at=now() where id=r.id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace,p_actor,'contract.link_issued','contract',r.contract_id::text,jsonb_build_object('request_id',r.id,'approval_id',a.id,'document_hash',r.document_hash));
 return jsonb_build_object('ok',true,'id',r.id);
end;
$$;
revoke all on function public.main_workspace_release_contract_signature(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.main_workspace_release_contract_signature(text,uuid,uuid,text) to service_role;
create function public.main_workspace_contract_signing_record(p_token_hash text,p_name text default null,p_strokes jsonb default null,p_ip_hash text default null,p_agent text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.workspace_contract_signature_requests%rowtype; v public.workspace_contract_versions%rowtype;
begin
 select s.* into strict r from public.workspace_contract_signature_requests s join public.workspace_settings w on w.workspace_id=s.workspace_id
 where s.token_hash=p_token_hash and s.status in ('pending','signed') and s.deleted_at is null and w.business_os_contracts_enabled
 and (s.expires_at>now() or (p_name is not null and s.status='pending' and s.signed_at is not null
      and s.signed_at>now()-interval '1 day')) for update of s;
 select * into strict v from public.workspace_contract_versions where workspace_id=r.workspace_id and contract_id=r.contract_id and id=r.version_id
 and deleted_at is null and document_hash=r.document_hash;
 if p_name is not null then
  if lower(btrim(p_name))<>lower(r.signer_name) or p_ip_hash is null or p_ip_hash !~ '^[a-f0-9]{64}$'
   or p_agent is null or length(p_agent)>500 or octet_length(coalesce(p_strokes::text,''))>48000 then raise exception 'signature_details_invalid'; end if;
  if r.signed_at is null then
   update public.workspace_contract_signature_requests set signature_name=btrim(p_name),signature_strokes=p_strokes,
   signed_at=now(),ip_hash=p_ip_hash,user_agent=p_agent,updated_at=now() where id=r.id returning * into r;
  end if;
 end if;
 return jsonb_build_object('id',r.id,'workspace',r.workspace_id,'version_id',v.id,'revision',v.revision,'title',v.title,'body',v.body,
 'document_hash',r.document_hash,'signer_name',r.signer_name,'signer_email',r.signer_email,'expires_at',r.expires_at,'signed_at',r.signed_at,
 'signature_name',r.signature_name,'strokes',r.signature_strokes,'ip_hash',r.ip_hash,'agent',r.user_agent,'status',r.status);
end;
$$;
create function public.main_workspace_archive_signed_contract(p_token_hash text,p_hash text,p_size int)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.workspace_contract_signature_requests%rowtype; v_doc uuid; v_file text;
begin
 select * into strict r from public.workspace_contract_signature_requests where token_hash=p_token_hash and signed_at is not null
 and status in ('pending','signed') and deleted_at is null for update;
 if r.status='signed' then return jsonb_build_object('ok',true,'document_id',r.certificate_document_id); end if;
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_size is null or p_size not between 1 and 10485760 then raise exception 'invalid_certificate'; end if;
 v_file:='signed-contract-'||r.id||'.pdf';
 insert into public.workspace_documents(workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,created_by,legal_hold,legal_hold_reason,legal_hold_set_at)
 values(r.workspace_id,r.workspace_id||'/signed-contracts/'||r.id||'/'||p_hash||'.pdf',v_file,'application/pdf',p_size,p_hash,'contract',
 r.created_by,true,'Signed contract and consent certificate',now()) returning id into v_doc;
 update public.workspace_contract_signature_requests set certificate_document_id=v_doc,status='signed',updated_at=now() where id=r.id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(r.workspace_id,null,'contract.signed','contract',r.contract_id::text,jsonb_build_object('request_id',r.id,'version',r.version_id,'document_hash',r.document_hash,'certificate_hash',p_hash,'document_id',v_doc));
 return jsonb_build_object('ok',true,'document_id',v_doc);
end;
$$;
revoke all on function public.main_workspace_contract_signing_record(text,text,jsonb,text,text),public.main_workspace_archive_signed_contract(text,text,int) from public,anon,authenticated;
grant execute on function public.main_workspace_contract_signing_record(text,text,jsonb,text,text),public.main_workspace_archive_signed_contract(text,text,int) to service_role;
commit;
