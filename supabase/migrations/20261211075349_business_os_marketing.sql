begin;
alter table public.workspace_settings add column business_os_marketing_enabled boolean not null default true,
 add column marketing_daily_cap integer not null default 100 check(marketing_daily_cap between 0 and 10000);
insert into public.workspace_permission_catalog(permission_key,label,description,default_roles,elevated) values
 ('marketing.manage','Manage campaigns','Manage campaign drafts and consent records',array['admin','manager']::app_role[],true)
on conflict(permission_key) do nothing;
do $$
declare old_check text;
begin
 select pg_get_expr(conbin,conrelid) into strict old_check from pg_constraint where conrelid='public.workspace_permission_overrides'::regclass and conname='workspace_permission_overrides_permission_key_check';
 alter table public.workspace_permission_overrides drop constraint workspace_permission_overrides_permission_key_check;
 execute 'alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check check ('||old_check||' or permission_key=''marketing.manage'')';
 select pg_get_expr(conbin,conrelid) into strict old_check from pg_constraint where conrelid='public.workspace_approval_policies'::regclass and conname='workspace_approval_policies_action_type_check';
 alter table public.workspace_approval_policies drop constraint workspace_approval_policies_action_type_check;
 execute 'alter table public.workspace_approval_policies add constraint workspace_approval_policies_action_type_check check ('||old_check||' or action_type=''marketing.send'')';
end; $$;
create function business_access.marketing_access(w text) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and exists(select 1 from public.workspace_settings where workspace_id=w and business_os_marketing_enabled)
 and public.main_workspace_user_has_permission(w,auth.uid(),'marketing.manage') and public.main_workspace_user_can_access_scope(w,auth.uid(),'workspace','*');
$$;
revoke all on function business_access.marketing_access(text) from public,anon,authenticated;
grant execute on function business_access.marketing_access(text) to authenticated;
create table public.workspace_marketing_audiences (
 id uuid primary key default gen_random_uuid(), workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 name text not null check(length(btrim(name)) between 1 and 120), company_filter text not null default '',
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 deleted_at timestamptz, unique(workspace_id,id)
);
create index marketing_audiences_recent on public.workspace_marketing_audiences(workspace_id,created_at desc) where deleted_at is null;
alter table public.workspace_marketing_audiences enable row level security;
create policy marketing_access on public.workspace_marketing_audiences for select to authenticated using(deleted_at is null and business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_audiences from public,anon,authenticated;
grant select on public.workspace_marketing_audiences to authenticated;
create table public.workspace_marketing_templates (
 id uuid primary key default gen_random_uuid(), workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 name text not null, channel text not null check(channel in ('email','whatsapp')), subject text not null, body text not null check(length(btrim(body)) between 1 and 8000), provider_template text, provider_approved_at timestamptz,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 deleted_at timestamptz, unique(workspace_id,id)
);
create index marketing_templates_recent on public.workspace_marketing_templates(workspace_id,created_at desc) where deleted_at is null;
alter table public.workspace_marketing_templates enable row level security;
create policy marketing_access on public.workspace_marketing_templates for select to authenticated using(deleted_at is null and business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_templates from public,anon,authenticated;
grant select on public.workspace_marketing_templates to authenticated;
create table public.workspace_marketing_consents (
 id uuid primary key default gen_random_uuid(), workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 customer_id uuid not null, channel text not null check(channel in ('email','whatsapp')), destination text not null, granted boolean not null, evidence text not null check(length(btrim(evidence)) between 3 and 1000), unique(workspace_id,customer_id,channel),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 deleted_at timestamptz, unique(workspace_id,id)
);
create index marketing_consents_recent on public.workspace_marketing_consents(workspace_id,created_at desc) where deleted_at is null;
alter table public.workspace_marketing_consents enable row level security;
create policy marketing_access on public.workspace_marketing_consents for select to authenticated using(deleted_at is null and business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_consents from public,anon,authenticated;
grant select on public.workspace_marketing_consents to authenticated;
create table public.workspace_marketing_campaigns (
 id uuid primary key default gen_random_uuid(), workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 name text not null, audience_id uuid not null, template_id uuid not null, schedule_at timestamptz not null, status text not null default 'draft' check(status in ('draft','awaiting_approval','queued','finished')), approval_id uuid unique references public.workspace_approval_requests(id), foreign key(workspace_id,audience_id) references public.workspace_marketing_audiences(workspace_id,id), foreign key(workspace_id,template_id) references public.workspace_marketing_templates(workspace_id,id),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 deleted_at timestamptz, unique(workspace_id,id)
);
create index marketing_campaigns_recent on public.workspace_marketing_campaigns(workspace_id,created_at desc) where deleted_at is null;
alter table public.workspace_marketing_campaigns enable row level security;
create policy marketing_access on public.workspace_marketing_campaigns for select to authenticated using(deleted_at is null and business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_campaigns from public,anon,authenticated;
grant select on public.workspace_marketing_campaigns to authenticated;
create table public.workspace_marketing_messages (
 id uuid primary key default gen_random_uuid(), workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 campaign_id uuid not null, consent_id uuid not null, destination text not null, status text not null default 'queued' check(status in ('queued','suppressed','sending','sent','failed')), provider_id text, unsubscribe_hash text, unique(workspace_id,campaign_id,consent_id), foreign key(workspace_id,campaign_id) references public.workspace_marketing_campaigns(workspace_id,id), foreign key(workspace_id,consent_id) references public.workspace_marketing_consents(workspace_id,id),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 deleted_at timestamptz, unique(workspace_id,id)
);
create index marketing_messages_recent on public.workspace_marketing_messages(workspace_id,created_at desc) where deleted_at is null;
alter table public.workspace_marketing_messages enable row level security;
create policy marketing_access on public.workspace_marketing_messages for select to authenticated using(deleted_at is null and business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_messages from public,anon,authenticated;
grant select on public.workspace_marketing_messages to authenticated;
create table public.workspace_marketing_events (
 id uuid primary key default gen_random_uuid(), workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 message_id uuid not null, event_type text not null check(event_type in ('sent','delivered','failed','unsubscribed','attributed')), invoice_id uuid, unique(workspace_id,message_id,event_type,invoice_id), foreign key(workspace_id,message_id) references public.workspace_marketing_messages(workspace_id,id),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 deleted_at timestamptz, unique(workspace_id,id)
);
create index marketing_events_recent on public.workspace_marketing_events(workspace_id,created_at desc) where deleted_at is null;
alter table public.workspace_marketing_events enable row level security;
create policy marketing_access on public.workspace_marketing_events for select to authenticated using(deleted_at is null and business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_events from public,anon,authenticated;
grant select on public.workspace_marketing_events to authenticated;
create function public.main_workspace_campaign_command(w text,cmd text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid();cc text;curr text;cap integer;result jsonb;previous jsonb;digest text;
 c public.workspace_marketing_campaigns%rowtype;t public.workspace_marketing_templates%rowtype;a public.workspace_marketing_audiences%rowtype;
 dest text;recipient uuid;v_channel text:=v->>'channel'; snapshot jsonb; approval public.workspace_approval_requests%rowtype; n integer;
begin
 if actor is null or not business_access.marketing_access(w) then raise exception using errcode='42501',message='campaign_access_denied'; end if;
 if k is null or jsonb_typeof(v) is distinct from 'object' then raise exception 'invalid_request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':marketing',0));
 digest:=encode(sha256(convert_to(jsonb_build_array(cmd,v)::text,'UTF8')),'hex');
 select metadata into previous from public.workspace_audit_events where workspace_id=w and actor_id=actor and correlation_id=k and entity_type='campaign_command';
 if found then
  if previous->>'hash' is distinct from digest then raise exception 'retry_payload_changed'; end if;
  return previous->'result';
 end if;
 select country_code,currency_code,marketing_daily_cap into strict cc,curr,cap from public.workspace_settings where workspace_id=w;
 result:=jsonb_build_object('ok',true,'id',k);
 case cmd
 when 'audience' then
  insert into public.workspace_marketing_audiences(id,workspace_id,country_code,name,company_filter,created_by)
  values(k,w,cc,btrim(v->>'name'),coalesce(btrim(v->>'company'),''),actor);
 when 'template' then
  insert into public.workspace_marketing_templates(id,workspace_id,country_code,name,channel,subject,body,provider_template,created_by)
  values(k,w,cc,v->>'name',v_channel,v->>'subject',v->>'body',nullif(v->>'provider_template',''),actor);
 when 'consent' then
  recipient:=(v->>'customer')::uuid;
  select case v_channel when 'email' then lower(btrim(email)) when 'whatsapp' then btrim(phone) end into strict dest from public.clients where workspace_id=w and id=recipient;
  if nullif(dest,'') is null then raise exception 'customer_contact_required'; end if;
  insert into public.workspace_marketing_consents(workspace_id,country_code,customer_id,channel,destination,granted,evidence,created_by)
  values(w,cc,recipient,v_channel,dest,(v->>'granted')::boolean,v->>'evidence',actor)
  on conflict(workspace_id,customer_id,channel) do update set destination=excluded.destination,granted=excluded.granted,evidence=excluded.evidence,updated_at=now();
  if not (v->>'granted')::boolean then
   update public.workspace_marketing_messages m set status='suppressed',updated_at=now()
   from public.workspace_marketing_consents s where s.workspace_id=w and s.customer_id=recipient and s.channel=(v->>'channel')
   and m.workspace_id=w and m.consent_id=s.id and m.status='queued';
  end if;
 when 'attribute' then
  if not public.main_workspace_user_has_permission(w,actor,'invoice.read') then raise exception 'invoice_access_denied'; end if;
  insert into public.workspace_marketing_events(id,workspace_id,country_code,message_id,event_type,invoice_id,created_by)
  select k,w,cc,m.id,'attributed',i.id,actor from public.workspace_marketing_messages m
   join public.workspace_marketing_consents s on s.workspace_id=w and s.id=m.consent_id
   join public.invoices i on i.workspace_id=w and i.client_id=s.customer_id
   where m.workspace_id=w and m.id=(v->>'message')::uuid and m.status='sent' and i.id=(v->>'invoice')::uuid
   and lower(i.status) not in ('draft','void','cancelled') and i.created_at>=m.updated_at;
  if not found then raise exception 'issued_invoice_and_matching_recipient_required'; end if;
 when 'draft' then
  insert into public.workspace_marketing_campaigns(id,workspace_id,country_code,name,audience_id,template_id,schedule_at,created_by)
  values(k,w,cc,v->>'name',(v->>'audience')::uuid,(v->>'template')::uuid,(v->>'schedule')::timestamptz,actor);
 when 'preview','request','queue' then
  select * into strict c from public.workspace_marketing_campaigns where workspace_id=w and id=(v->>'campaign')::uuid and deleted_at is null for update;
  select * into strict t from public.workspace_marketing_templates where workspace_id=w and id=c.template_id and deleted_at is null;
  select * into strict a from public.workspace_marketing_audiences where workspace_id=w and id=c.audience_id and deleted_at is null;
  select jsonb_build_object('campaign',c.id,'country',cc,'schedule',c.schedule_at,'subject',t.subject,'body',t.body,'channel',t.channel,'template',t.provider_template,
    'recipients',coalesce(jsonb_agg(jsonb_build_array(s.id,s.destination) order by s.id),'[]'::jsonb)) into snapshot
  from public.workspace_marketing_consents s join public.clients cl on cl.workspace_id=s.workspace_id and cl.id=s.customer_id
  where s.workspace_id=w and s.deleted_at is null and s.granted and s.channel=t.channel and s.country_code=cc
  and s.destination=case t.channel when 'email' then lower(btrim(cl.email)) else btrim(cl.phone) end
  and (a.company_filter='' or lower(cl.company)=lower(a.company_filter));
  n:=jsonb_array_length(snapshot->'recipients');
  if cmd='preview' then return jsonb_build_object('ok',true,'subject',t.subject,'body',t.body,'count',n); end if;
  if n=0 or n>cap then raise exception 'recipient_count_outside_daily_cap'; end if;
  if t.channel='whatsapp' and (t.provider_approved_at is null or nullif(t.provider_template,'') is null) then raise exception 'approved_whatsapp_template_required'; end if;
  if cmd='request' then
   if c.status<>'draft' then raise exception 'campaign_already_requested'; end if;
   insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,escalation_after_hours,escalation_role,prevent_self_approval,created_by,updated_by)
   values(w,'marketing.send',true,0,curr,array['admin'::app_role],24,'admin',true,actor,actor) on conflict(workspace_id,action_type) do nothing;
   result:=public.main_workspace_request_approval_v2(w,actor,'marketing.send','campaign',c.id::text,0,curr,snapshot,'{"document_type":"campaign"}');
   if result->>'ok' is distinct from 'true' then raise exception 'approval_required'; end if;
   update public.workspace_marketing_campaigns set status='awaiting_approval',approval_id=(result->>'request_id')::uuid,updated_at=now() where id=c.id;
  else
   if c.status<>'awaiting_approval' then raise exception 'approval_required'; end if;
   select * into strict approval from public.workspace_approval_requests where workspace_id=w and id=c.approval_id and requested_by=actor and action_type='marketing.send'
   and entity_id=c.id::text and status='approved' and consumed_at is null and expires_at>now() and stale_at is null for update;
   if approval.approval_snapshot is distinct from snapshot then raise exception 'audience_changed_new_approval_required'; end if;
   if n+(select count(*) from public.workspace_marketing_messages m join public.workspace_marketing_campaigns p on p.id=m.campaign_id
      where m.workspace_id=w and (p.schedule_at at time zone 'UTC')::date=(c.schedule_at at time zone 'UTC')::date and m.status<>'suppressed')>cap then raise exception 'daily_cap_reached'; end if;
   insert into public.workspace_marketing_messages(workspace_id,country_code,campaign_id,consent_id,destination,created_by)
   select w,cc,c.id,(r->>0)::uuid,r->>1,actor from jsonb_array_elements(snapshot->'recipients') r;
   get diagnostics n=row_count;
   if n<>jsonb_array_length(snapshot->'recipients') then raise exception 'queue_verification_failed'; end if;
   update public.workspace_approval_requests set consumed_at=now(),consumed_by=actor where id=approval.id;
   update public.workspace_marketing_campaigns set status='queued',updated_at=now() where id=c.id;
   result:=jsonb_build_object('ok',true,'id',c.id,'queued',n);
  end if;
 else raise exception 'unknown_campaign_command';
 end case;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'marketing.'||cmd,'campaign_command',coalesce(v->>'campaign',k::text),k,jsonb_build_object('hash',digest,'result',result));
 return result;
end;
$$;
revoke all on function public.main_workspace_campaign_command(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_campaign_command(text,text,uuid,jsonb) to authenticated;
-- Only a trusted delivery worker can claim a message. A claim is never implicitly retried after a provider timeout.
create function public.main_workspace_marketing_claim(w text,p_message uuid,p_token_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.workspace_marketing_messages%rowtype;c public.workspace_marketing_campaigns%rowtype;
 s public.workspace_marketing_consents%rowtype;t public.workspace_marketing_templates%rowtype; dest text; cap int;
begin
 perform pg_advisory_xact_lock(hashtextextended(w||':marketing',0));
 if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_unsubscribe_token'; end if;
 select marketing_daily_cap into strict cap from public.workspace_settings where workspace_id=w and business_os_marketing_enabled;
 select * into strict m from public.workspace_marketing_messages where workspace_id=w and id=p_message and status='queued' and deleted_at is null for update;
 select * into strict c from public.workspace_marketing_campaigns where workspace_id=w and id=m.campaign_id and status='queued' and schedule_at<=now() and deleted_at is null;
 select * into strict t from public.workspace_marketing_templates where workspace_id=w and id=c.template_id and deleted_at is null;
 select * into strict s from public.workspace_marketing_consents where workspace_id=w and id=m.consent_id for update;
 select case t.channel when 'email' then lower(btrim(email)) else btrim(phone) end into dest from public.clients where workspace_id=w and id=s.customer_id;
 if not s.granted or s.deleted_at is not null or dest is distinct from m.destination or s.destination is distinct from dest then
  update public.workspace_marketing_messages set status='suppressed',updated_at=now() where id=m.id;
  return jsonb_build_object('ok',false,'reason','unsubscribed');
 end if;
 if t.channel='whatsapp' and (t.provider_approved_at is null or t.provider_template is null) then raise exception 'approved_template_required'; end if;
 if (select count(*) from public.workspace_marketing_messages where workspace_id=w and status in ('sending','sent','failed') and updated_at>now()-interval '1 day')>=cap
 or (select count(*) from public.workspace_marketing_messages where workspace_id=w and status in ('sending','sent','failed') and updated_at>now()-interval '1 minute')>=10 then return jsonb_build_object('ok',false,'reason','rate_limit'); end if;
 update public.workspace_marketing_messages set status='sending',unsubscribe_hash=p_token_hash,updated_at=now() where id=m.id;
 return jsonb_build_object('ok',true,'to',dest,'subject',t.subject,'body',t.body,'channel',t.channel,'template',t.provider_template,'country',c.country_code);
end; $$;
create function public.main_workspace_marketing_receipt(w text,p_message uuid,p_provider text)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.workspace_marketing_messages%rowtype;
begin
 if nullif(btrim(p_provider),'') is null then return false; end if;
 select * into strict m from public.workspace_marketing_messages where workspace_id=w and id=p_message for update;
 if m.status='sent' then return m.provider_id=p_provider; end if;
 if m.status<>'sending' then return false; end if;
 update public.workspace_marketing_messages set status='sent',provider_id=p_provider,updated_at=now() where id=m.id;
 insert into public.workspace_marketing_events(workspace_id,country_code,message_id,event_type,created_by) values(w,m.country_code,m.id,'sent',m.created_by);
 insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id,metadata) values(w,'marketing.provider_accepted','campaign_message',m.id::text,jsonb_build_object('provider_id',p_provider));
 if not exists(select 1 from public.workspace_marketing_messages where workspace_id=w and campaign_id=m.campaign_id and status in ('sending','queued')) then
  update public.workspace_marketing_campaigns set status='finished',updated_at=now() where workspace_id=w and id=m.campaign_id;
 end if;
 return true;
end; $$;
create unique index marketing_unsubscribe_hash on public.workspace_marketing_messages(unsubscribe_hash) where unsubscribe_hash is not null;
create function public.main_workspace_marketing_unsubscribe(p_hash text)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.workspace_marketing_messages%rowtype;
begin
 select * into m from public.workspace_marketing_messages where unsubscribe_hash=p_hash and deleted_at is null;
 if not found then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(m.workspace_id||':marketing',0));
 update public.workspace_marketing_consents set granted=false,evidence='Recipient used unsubscribe link',updated_at=now() where workspace_id=m.workspace_id and id=m.consent_id and granted;
 if found then
  update public.workspace_marketing_messages set status='suppressed',updated_at=now() where workspace_id=m.workspace_id and consent_id=m.consent_id and status='queued';
  insert into public.workspace_marketing_events(workspace_id,country_code,message_id,event_type,created_by) values(m.workspace_id,m.country_code,m.id,'unsubscribed',m.created_by);
  insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id) values(m.workspace_id,'marketing.unsubscribed','campaign_message',m.id::text);
 end if;
 return true;
end; $$;
revoke all on function public.main_workspace_marketing_claim(text,uuid,text),public.main_workspace_marketing_receipt(text,uuid,text),public.main_workspace_marketing_unsubscribe(text) from public,anon,authenticated;
grant execute on function public.main_workspace_marketing_claim(text,uuid,text),public.main_workspace_marketing_receipt(text,uuid,text),public.main_workspace_marketing_unsubscribe(text) to service_role;

create unique index marketing_one_attribution_per_invoice on public.workspace_marketing_events(workspace_id,invoice_id) where event_type='attributed' and deleted_at is null;
create function public.main_workspace_campaign_result(w text,p_campaign uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare amounts jsonb; statuses jsonb;
begin
 if auth.uid() is null or not business_access.marketing_access(w) then raise exception using errcode='42501',message='campaign_access_denied'; end if;
 select jsonb_object_agg(status,total) into statuses from (select status,count(*) total from public.workspace_marketing_messages
 where workspace_id=w and campaign_id=p_campaign group by status) m;
 select jsonb_object_agg(currency,total) into amounts from (select i.currency,sum(i.total) total from public.workspace_marketing_events e
 join public.workspace_marketing_messages m on m.workspace_id=e.workspace_id and m.id=e.message_id join public.invoices i on i.workspace_id=e.workspace_id and i.id=e.invoice_id
 where e.workspace_id=w and m.campaign_id=p_campaign and e.event_type='attributed' and lower(i.status) not in ('draft','void','cancelled') group by i.currency) t;
 return jsonb_build_object('messages',coalesce(statuses,'{}'),'attributed_revenue',coalesce(amounts,'{}'));
end; $$;
revoke all on function public.main_workspace_campaign_result(text,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_campaign_result(text,uuid) to authenticated;

-- Configure a dedicated bearer secret and Edge origin in Vault for the target environment.
-- Until both exist, this schedule makes no outbound request.
select cron.schedule('plivex-marketing-approved-due','* * * * *',$job$
 select net.http_post(url:=rtrim(u.decrypted_secret,'/')||'/functions/v1/workspace-platform',
  headers:=jsonb_build_object('Content-Type','application/json','x-marketing-scheduler',k.decrypted_secret),
  body:='{"action":"marketing.sweep"}'::jsonb,timeout_milliseconds:=30000)
 from vault.decrypted_secrets u cross join vault.decrypted_secrets k where u.name='marketing_edge_origin'
 and k.name='marketing_scheduler_secret' and u.decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co/?$'
 and length(k.decrypted_secret)>=32 and exists(select 1 from public.workspace_marketing_campaigns where status='queued' and schedule_at<=now() and deleted_at is null)
$job$);
commit;
