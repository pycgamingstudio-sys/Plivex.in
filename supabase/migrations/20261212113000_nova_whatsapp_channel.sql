begin;

insert into public.workspace_entitlement_definitions(feature_key,description,unit_name,metered)
values ('nova.whatsapp','Nova WhatsApp business assistant','message',true) on conflict do nothing;
insert into public.workspace_plan_entitlement_map(internal_plan_key,plan_version,feature_key,enabled,limit_value)
select distinct internal_plan_key,plan_version,'nova.whatsapp',true,60
from public.workspace_plan_entitlement_map where internal_plan_key='pro'
on conflict do nothing;

-- Only explicitly invited workspaces can use the pilot, and a lapsed paid plan
-- still revokes the connection even when the pilot invitation has not expired.
create function public.main_workspace_wa_entitled(w text)
returns boolean language sql stable security invoker set search_path=pg_catalog,public as $$
 select public.main_workspace_has_entitlement(w,'nova.whatsapp')
 and exists(select 1 from public.workspace_entitlement_overrides o where o.workspace_id=w
  and o.feature_key='nova.whatsapp' and o.enabled and o.starts_at<=now() and (o.expires_at is null or o.expires_at>now()))
 and (
  exists(select 1 from public.subscriptions s join public.workspace_plan_entitlement_map m
   on m.internal_plan_key=coalesce(s.internal_plan_key,s.tier::text) and m.plan_version=s.plan_version
   where s.workspace_id=w and m.feature_key='nova.whatsapp' and m.enabled and not s.provider_paused
    and s.status::text in ('active','trial') and ((s.expires_at is null or s.expires_at>now()) or s.grace_until>now())
    and (s.started_at is null or s.started_at<=now()))
  or exists(select 1 from public.workspace_grandfathered_contracts g join public.workspace_plan_entitlement_map m
   on m.internal_plan_key=g.internal_plan_key and m.plan_version=g.plan_version
   where g.workspace_id=w and m.feature_key='nova.whatsapp' and m.enabled and g.starts_at<=now() and (g.ends_at is null or g.ends_at>now()))
 );
$$;
revoke all on function public.main_workspace_wa_entitled(text) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_entitled(text) to service_role;

create table public.nova_wa_links (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 created_by uuid not null references auth.users(id),
 role_at_request public.app_role not null,
 code_hash text unique,
 sender_hash text,
 masked_number text,
 state text not null check(state in ('waiting','review','linked','revoked')),
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 deleted_at timestamptz
);
create unique index nova_wa_active_sender on public.nova_wa_links(sender_hash) where state='linked';
create unique index nova_wa_active_user on public.nova_wa_links(created_by) where state='linked';
create index nova_wa_links_actor on public.nova_wa_links(created_by,created_at desc);

create table public.nova_wa_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id text references public.workspace_settings(workspace_id),
 created_by uuid references auth.users(id),
 sender_hash text not null,
 event_hash text not null unique,
 kind text not null,
 media boolean not null default false,
 counted boolean not null default false,
 token_units integer not null default 0 check(token_units between 0 and 8192),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 deleted_at timestamptz
);
create index nova_wa_events_sender on public.nova_wa_events(sender_hash,kind,created_at);
create index nova_wa_events_workspace on public.nova_wa_events(workspace_id,created_at) where counted;

create table public.nova_wa_drafts (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 created_by uuid not null references auth.users(id),
 link_id uuid not null references public.nova_wa_links(id),
 kind text not null check(kind in ('task','document','business_request')),
 details jsonb not null check(jsonb_typeof(details)='object' and octet_length(details::text)<6000),
 fingerprint text,
 secondary_fingerprint text,
 file_fingerprint text,
 media_source_id text,
 media_mime text,
 vault_document_id uuid,
 whatsapp_edit_requested_at timestamptz,
 state text not null default 'review' check(state in ('review','saved','cancelled')),
 expires_at timestamptz not null default now()+interval '30 days',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 deleted_at timestamptz
);
create index nova_wa_drafts_owner on public.nova_wa_drafts(workspace_id,created_by,created_at desc);
create index nova_wa_drafts_fingerprint on public.nova_wa_drafts(workspace_id,fingerprint) where fingerprint is not null and deleted_at is null;

do $$ declare t text; begin
 foreach t in array array['nova_wa_links','nova_wa_events','nova_wa_drafts'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('create policy nova_wa_service_only on public.%I for all to anon,authenticated using(false) with check(false)',t);
 end loop;
end $$;

create function public.main_workspace_wa_app(w text,actor uuid,operation text,digest text default null,link uuid default null,changes jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare member_role public.app_role; row_link public.nova_wa_links%rowtype; info jsonb; used int; media_used int; tokens int;
begin
 perform pg_advisory_xact_lock(hashtextextended(actor::text,141));
 select role into member_role from public.workspace_members where workspace_id=w and user_id=actor and status='active';
 if member_role is null then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 if operation='unlink' then
  update public.nova_wa_links set state='revoked',deleted_at=now(),updated_at=now() where created_by=actor and state<>'revoked';
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type) values(w,actor,'nova.whatsapp_unlinked','workspace');
  return jsonb_build_object('ok',true);
 end if;
 if not public.main_workspace_wa_entitled(w) then
  update public.nova_wa_links set state='revoked',deleted_at=now(),updated_at=now() where created_by=actor and workspace_id=w and state<>'revoked';
  if operation<>'status' then return jsonb_build_object('ok',false,'error','PLAN_REQUIRED'); end if;
 end if;
 if operation='start' and digest ~ '^[0-9a-f]{64}$' then
  update public.nova_wa_links set state='revoked',deleted_at=now(),updated_at=now() where created_by=actor and state in ('waiting','review');
  insert into public.nova_wa_links(workspace_id,created_by,role_at_request,code_hash,state,expires_at)
  values(w,actor,member_role,digest,'waiting',now()+interval '10 minutes');
  return jsonb_build_object('ok',true);
 elsif operation='confirm' then
  select * into row_link from public.nova_wa_links where id=link and workspace_id=w and created_by=actor
   and state='review' and expires_at>now() and role_at_request=member_role for update;
  if not found then return jsonb_build_object('ok',false,'error','LINK_EXPIRED'); end if;
  perform pg_advisory_xact_lock(hashtextextended(row_link.sender_hash,142));
  update public.nova_wa_links set state='revoked',updated_at=now(),deleted_at=now()
   where sender_hash=row_link.sender_hash and state='linked' and (expires_at<=now()
    or not exists(select 1 from public.workspace_members m where m.workspace_id=nova_wa_links.workspace_id and m.user_id=nova_wa_links.created_by and m.status='active')
    or not public.main_workspace_wa_entitled(workspace_id));
  if exists(select 1 from public.nova_wa_links where sender_hash=row_link.sender_hash and state='linked' and created_by<>actor)
   then return jsonb_build_object('ok',false,'error','NUMBER_ALREADY_LINKED'); end if;
  update public.nova_wa_links set state='revoked',updated_at=now(),deleted_at=now() where created_by=actor and state='linked';
  update public.nova_wa_links set state='linked',code_hash=null,expires_at=now()+interval '30 days',updated_at=now() where id=link;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
  values(w,actor,'nova.whatsapp_linked','workspace',w);
  return jsonb_build_object('ok',true);
 elsif operation in ('edit_draft','cancel_draft') then
  update public.nova_wa_drafts d set details=case when operation='edit_draft' and d.details ? 'operation' then
    d.details || jsonb_build_object('reference',left(coalesce(changes->>'reference',''),240))
   when operation='edit_draft' then changes-'operation' else d.details end,
   state=case when operation='cancel_draft' then 'cancelled' else d.state end,
   deleted_at=case when operation='cancel_draft' then now() else null end,updated_at=now()
   where d.id=link and d.workspace_id=w and d.created_by=actor and d.state='review'
    and d.expires_at>now() and d.deleted_at is null
    and (operation='cancel_draft' or (d.kind<>'task' and jsonb_typeof(changes)='object' and octet_length(changes::text)<6000));
  if not found then return jsonb_build_object('ok',false,'error','DRAFT_UNAVAILABLE'); end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
   values(w,actor,'nova.whatsapp_'||operation,'whatsapp_draft',link::text);
  return jsonb_build_object('ok',true);
 elsif operation='status' then
  select jsonb_build_object('id',l.id,'state',l.state,'number',l.masked_number,'expires_at',l.expires_at,'workspace_id',l.workspace_id)
   into info from public.nova_wa_links l where l.created_by=actor and l.state<>'revoked' and l.expires_at>now()
   and (l.workspace_id=w or l.state='linked')
   and exists(select 1 from public.workspace_members m where m.workspace_id=l.workspace_id and m.user_id=actor and m.status='active')
   order by case l.state when 'review' then 0 when 'waiting' then 1 else 2 end,l.created_at desc limit 1;
  select count(*),count(*) filter (where media),coalesce(sum(token_units),0) into used,media_used,tokens from public.nova_wa_events
   where workspace_id=w and counted and created_at>=date_trunc('day',now(),'UTC')
   and (member_role in ('admin','manager') or created_by=actor);
  return jsonb_build_object('ok',true,'connection',info,'messages',used,'media',media_used,'message_limit',60,'media_limit',8,'reserved_tokens',tokens,'token_limit',65536,
    'workspaces',(select coalesce(jsonb_agg(jsonb_build_object('id',m.workspace_id,'name',coalesce(b.name,m.workspace_id)) order by m.workspace_id),'[]'::jsonb)
    from public.workspace_members m left join public.business_profile b on b.workspace_id=m.workspace_id
    where m.user_id=actor and m.status='active'),
   'drafts',(select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from
    (select id,kind,details,created_at,(media_source_id is not null) as file_available,(vault_document_id is not null) as saved_to_vault from public.nova_wa_drafts where workspace_id=w and created_by=actor
     and state='review' and deleted_at is null and expires_at>now() order by created_at desc limit 20) d));
 end if;
 return jsonb_build_object('ok',false,'error','INVALID_REQUEST');
end $$;

create function public.main_workspace_wa_receive(sender text,event_key text,operation text,digest text,mask text,is_media boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare row_link public.nova_wa_links%rowtype; id_event uuid; used int; media_used int;
begin
 if sender !~ '^[a-f0-9]{64}$' or event_key !~ '^[a-f0-9]{64}$' then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(sender,142));
 insert into public.nova_wa_events(sender_hash,event_hash,kind) values(sender,event_key,'received')
 on conflict(event_hash) do nothing returning id into id_event;
 if id_event is null then return null; end if;
 if operation='link' then
  if (select count(*) from public.nova_wa_events where sender_hash=sender and kind in ('link_rejected','link_review') and created_at>now()-interval '1 hour')>=5 then
   return null;
  end if;
  update public.nova_wa_links l set state='review',sender_hash=sender,masked_number=mask,code_hash=null,updated_at=now()
   where code_hash=digest and l.state='waiting' and l.expires_at>now()
    and exists(select 1 from public.workspace_members m where m.workspace_id=l.workspace_id and m.user_id=l.created_by
     and m.status='active' and m.role=l.role_at_request)
    and public.main_workspace_wa_entitled(l.workspace_id) returning * into row_link;
  update public.nova_wa_events set kind=case when row_link.id is null then 'link_rejected' else 'link_review' end,
   workspace_id=row_link.workspace_id,created_by=row_link.created_by where id=id_event;
  return jsonb_build_object('kind',case when row_link.id is null then 'invalid_link' else 'confirm_in_app' end);
 end if;
 select * into row_link from public.nova_wa_links where sender_hash=sender and state='linked';
 if row_link.id is null or row_link.expires_at<=now()
 or not exists(select 1 from public.workspace_members m where m.workspace_id=row_link.workspace_id and m.user_id=row_link.created_by and m.status='active')
 or not public.main_workspace_wa_entitled(row_link.workspace_id) then
  if row_link.id is not null then update public.nova_wa_links set state='revoked',updated_at=now(),deleted_at=now() where id=row_link.id; end if;
  if exists(select 1 from public.nova_wa_events where sender_hash=sender and kind='unknown_reply' and created_at>now()-interval '1 hour') then return null; end if;
  update public.nova_wa_events set kind='unknown_reply' where id=id_event;
  return jsonb_build_object('kind','unknown');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(row_link.workspace_id,143));
 select count(*),count(*) filter (where media) into used,media_used from public.nova_wa_events
  where workspace_id=row_link.workspace_id and counted and created_at>=date_trunc('day',now(),'UTC');
 update public.nova_wa_events set workspace_id=row_link.workspace_id,created_by=row_link.created_by,
  media=is_media,counted=(used<60 and (not is_media or media_used<8)),
  kind=case when used>=60 or (is_media and media_used>=8) then 'quota_denied' else 'accepted' end where id=id_event;
 if used>=60 or (is_media and media_used>=8) then return null; end if;
 return jsonb_build_object('kind','linked','link',row_link.id,'event',id_event);
end $$;

revoke all on function public.main_workspace_wa_app(text,uuid,text,text,uuid,jsonb),
 public.main_workspace_wa_receive(text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_app(text,uuid,text,text,uuid,jsonb),
 public.main_workspace_wa_receive(text,text,text,text,text,boolean) to service_role;
commit;
