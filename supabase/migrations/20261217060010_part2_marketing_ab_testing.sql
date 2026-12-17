begin;
create table if not exists public.workspace_marketing_experiments(
 id uuid primary key default gen_random_uuid(),workspace_id text not null,campaign_id uuid not null,
 name text not null check(length(btrim(name)) between 1 and 120),
 primary_metric text not null default 'revenue' check(primary_metric in ('sent','revenue')),
 status text not null default 'running' check(status in ('running','paused','completed')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(workspace_id,id),foreign key(workspace_id,campaign_id) references public.workspace_marketing_campaigns(workspace_id,id)
);
create table if not exists public.workspace_marketing_variants(
 id uuid primary key default gen_random_uuid(),workspace_id text not null,experiment_id uuid not null,template_id uuid not null,
 variant_key text not null check(length(btrim(variant_key)) between 1 and 40),
 allocation_percent integer not null check(allocation_percent between 1 and 100),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(workspace_id,id),unique(workspace_id,experiment_id,variant_key),
 foreign key(workspace_id,experiment_id) references public.workspace_marketing_experiments(workspace_id,id),
 foreign key(workspace_id,template_id) references public.workspace_marketing_templates(workspace_id,id)
);
alter table public.workspace_marketing_messages add column if not exists variant_id uuid;
alter table public.workspace_marketing_events add column if not exists variant_id uuid;
alter table public.workspace_marketing_messages add constraint workspace_marketing_message_variant_fk
 foreign key(workspace_id,variant_id) references public.workspace_marketing_variants(workspace_id,id) not valid;
alter table public.workspace_marketing_messages validate constraint workspace_marketing_message_variant_fk;
alter table public.workspace_marketing_events add constraint workspace_marketing_event_variant_fk
 foreign key(workspace_id,variant_id) references public.workspace_marketing_variants(workspace_id,id) not valid;
alter table public.workspace_marketing_events validate constraint workspace_marketing_event_variant_fk;
create index workspace_marketing_experiments_campaign on public.workspace_marketing_experiments(workspace_id,campaign_id,status);
create index workspace_marketing_variants_experiment on public.workspace_marketing_variants(workspace_id,experiment_id,created_at);
alter table public.workspace_marketing_experiments enable row level security;
alter table public.workspace_marketing_variants enable row level security;
create policy marketing_experiments_read on public.workspace_marketing_experiments for select to authenticated using(business_access.marketing_access(workspace_id));
create policy marketing_variants_read on public.workspace_marketing_variants for select to authenticated using(business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_experiments,public.workspace_marketing_variants from public,anon,authenticated;
grant select on public.workspace_marketing_experiments,public.workspace_marketing_variants to authenticated;
CREATE OR REPLACE FUNCTION public.main_workspace_campaign_command(w text, cmd text, k uuid, v jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  if exists(select 1 from public.workspace_marketing_audiences where workspace_id=w and deleted_at is null and lower(name)=lower(btrim(v->>'name'))) then
    raise exception 'audience_name_already_exists';
  end if;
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
 when 'experiment' then
  select * into strict c from public.workspace_marketing_campaigns where workspace_id=w and id=(v->>'campaign')::uuid and status='draft' and deleted_at is null for update;
  insert into public.workspace_marketing_experiments(id,workspace_id,campaign_id,name,primary_metric,created_by)
  values(k,w,c.id,btrim(v->>'name'),coalesce(v->>'primary_metric','revenue'),actor);
 when 'variant' then
  if not exists(select 1 from public.workspace_marketing_experiments e join public.workspace_marketing_campaigns c on c.workspace_id=e.workspace_id and c.id=e.campaign_id
    join public.workspace_marketing_templates base on base.workspace_id=c.workspace_id and base.id=c.template_id
    join public.workspace_marketing_templates variant on variant.workspace_id=w and variant.id=(v->>'template')::uuid and variant.channel=base.channel
    where e.workspace_id=w and e.id=(v->>'experiment')::uuid and e.status='running' and c.status='draft' and variant.deleted_at is null) then
    raise exception 'experiment_variant_template_mismatch';
  end if;
  if (select coalesce(sum(allocation_percent),0) from public.workspace_marketing_variants where workspace_id=w and experiment_id=(v->>'experiment')::uuid)+coalesce((v->>'allocation_percent')::int,0)>100 then
    raise exception 'experiment_allocation_over_100';
  end if;
  insert into public.workspace_marketing_variants(id,workspace_id,experiment_id,template_id,variant_key,allocation_percent,created_by)
  values(k,w,(v->>'experiment')::uuid,(v->>'template')::uuid,btrim(v->>'variant_key'),(v->>'allocation_percent')::int,actor);
 when 'automation_rule' then
  if not exists(select 1 from public.workspace_marketing_campaigns where workspace_id=w and id=(v->>'campaign')::uuid and status='draft' and deleted_at is null) then
    raise exception 'automation_campaign_must_be_draft';
  end if;
  insert into public.workspace_marketing_automation_rules(id,workspace_id,campaign_id,trigger_type,created_by)
  values(k,w,(v->>'campaign')::uuid,v->>'trigger_type',actor);
 when 'attribute' then
  if not public.main_workspace_user_has_permission(w,actor,'invoice.read') then raise exception 'invoice_access_denied'; end if;
  insert into public.workspace_marketing_events(id,workspace_id,country_code,message_id,event_type,invoice_id,variant_id,created_by)
  select k,w,cc,m.id,'attributed',i.id,m.variant_id,actor from public.workspace_marketing_messages m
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
    'variants',coalesce((select jsonb_agg(jsonb_build_object('key',v.variant_key,'template',v.template_id,'allocation_percent',v.allocation_percent) order by v.variant_key)
      from public.workspace_marketing_variants v join public.workspace_marketing_experiments e on e.workspace_id=v.workspace_id and e.id=v.experiment_id
      where e.workspace_id=w and e.campaign_id=c.id and e.status='running'),'[]'::jsonb),
    'recipients',coalesce(jsonb_agg(jsonb_build_array(s.id,s.destination) order by s.id),'[]'::jsonb)) into snapshot
  from public.workspace_marketing_consents s join public.clients cl on cl.workspace_id=s.workspace_id and cl.id=s.customer_id
  where s.workspace_id=w and s.deleted_at is null and s.granted and s.channel=t.channel and s.country_code=cc
  and s.destination=case t.channel when 'email' then lower(btrim(cl.email)) else btrim(cl.phone) end
  and (a.company_filter='' or lower(cl.company)=lower(a.company_filter));
  n:=jsonb_array_length(snapshot->'recipients');
  if cmd='preview' then return jsonb_build_object('ok',true,'subject',t.subject,'body',t.body,'count',n); end if;
  if n=0 or n>cap then raise exception 'recipient_count_outside_daily_cap'; end if;
  if exists(select 1 from public.workspace_marketing_experiments e where e.workspace_id=w and e.campaign_id=c.id and e.status='running')
    and coalesce((select sum(v.allocation_percent) from public.workspace_marketing_variants v join public.workspace_marketing_experiments e on e.workspace_id=v.workspace_id and e.id=v.experiment_id
      where e.workspace_id=w and e.campaign_id=c.id and e.status='running'),0)<>100 then
    raise exception 'experiment_allocation_must_equal_100';
  end if;
  if t.channel='whatsapp' and (t.provider_approved_at is null or nullif(t.provider_template,'') is null) then raise exception 'approved_whatsapp_template_required'; end if;
  if exists(select 1 from public.workspace_marketing_variants v
    join public.workspace_marketing_experiments e on e.workspace_id=v.workspace_id and e.id=v.experiment_id
    join public.workspace_marketing_templates vt on vt.workspace_id=v.workspace_id and vt.id=v.template_id
    where e.workspace_id=w and e.campaign_id=c.id and e.status='running' and vt.channel='whatsapp'
      and (vt.provider_approved_at is null or nullif(vt.provider_template,'') is null)) then
    raise exception 'approved_whatsapp_variant_template_required';
  end if;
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
   insert into public.workspace_marketing_messages(workspace_id,country_code,campaign_id,consent_id,destination,created_by,variant_id)
   select w,cc,c.id,(r->>0)::uuid,r->>1,actor,(
     select v.id from (
       select id,sum(allocation_percent) over(order by created_at,id) cumulative
       from public.workspace_marketing_variants
       where workspace_id=w and experiment_id=(select id from public.workspace_marketing_experiments where workspace_id=w and campaign_id=c.id and status='running' limit 1)
     ) v
     where mod(abs(hashtext((r->>0)||':'||c.id::text)::bigint),100)<v.cumulative
     order by v.cumulative limit 1
   ) from jsonb_array_elements(snapshot->'recipients') r;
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
$function$;

CREATE OR REPLACE FUNCTION public.main_workspace_marketing_claim(w text, p_message uuid, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare m public.workspace_marketing_messages%rowtype;c public.workspace_marketing_campaigns%rowtype;
 s public.workspace_marketing_consents%rowtype;t public.workspace_marketing_templates%rowtype; dest text; cap int;
begin
 perform pg_advisory_xact_lock(hashtextextended(w||':marketing',0));
 if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_unsubscribe_token'; end if;
 select marketing_daily_cap into strict cap from public.workspace_settings where workspace_id=w and business_os_marketing_enabled;
 select * into strict m from public.workspace_marketing_messages where workspace_id=w and id=p_message and status='queued' and deleted_at is null for update;
 select * into strict c from public.workspace_marketing_campaigns where workspace_id=w and id=m.campaign_id and status='queued' and schedule_at<=now() and deleted_at is null;
 select * into strict t from public.workspace_marketing_templates where workspace_id=w and id=coalesce(
   (select v.template_id from public.workspace_marketing_variants v where v.workspace_id=w and v.id=m.variant_id),c.template_id) and deleted_at is null;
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
end; $function$;

CREATE OR REPLACE FUNCTION public.main_workspace_marketing_receipt(w text, p_message uuid, p_provider text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare m public.workspace_marketing_messages%rowtype;
begin
 if nullif(btrim(p_provider),'') is null then return false; end if;
 select * into strict m from public.workspace_marketing_messages where workspace_id=w and id=p_message for update;
 if m.status='sent' then return m.provider_id=p_provider; end if;
 if m.status<>'sending' then return false; end if;
 update public.workspace_marketing_messages set status='sent',provider_id=p_provider,updated_at=now() where id=m.id;
 insert into public.workspace_marketing_events(workspace_id,country_code,message_id,event_type,variant_id,created_by) values(w,m.country_code,m.id,'sent',m.variant_id,m.created_by);
 insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id,metadata) values(w,'marketing.provider_accepted','campaign_message',m.id::text,jsonb_build_object('provider_id',p_provider));
 if not exists(select 1 from public.workspace_marketing_messages where workspace_id=w and campaign_id=m.campaign_id and status in ('sending','queued')) then
  update public.workspace_marketing_campaigns set status='finished',updated_at=now() where workspace_id=w and id=m.campaign_id;
 end if;
 return true;
end; $function$;

CREATE OR REPLACE FUNCTION public.main_workspace_campaign_result(w text, p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare amounts jsonb; statuses jsonb; variants jsonb;
begin
 if auth.uid() is null or not business_access.marketing_access(w) then raise exception using errcode='42501',message='campaign_access_denied'; end if;
 select jsonb_object_agg(status,total) into statuses from (select status,count(*) total from public.workspace_marketing_messages
 where workspace_id=w and campaign_id=p_campaign group by status) m;
 select jsonb_object_agg(currency,total) into amounts from (select i.currency,sum(i.total) total from public.workspace_marketing_events e
 join public.workspace_marketing_messages m on m.workspace_id=e.workspace_id and m.id=e.message_id join public.invoices i on i.workspace_id=e.workspace_id and i.id=e.invoice_id
 where e.workspace_id=w and m.campaign_id=p_campaign and e.event_type='attributed' and lower(i.status) not in ('draft','void','cancelled') group by i.currency) t;
 select jsonb_agg(jsonb_build_object('variant',v.variant_key,'sent',v.sent,'attributed_revenue',v.revenue)) into variants
 from (select x.id,x.variant_key,
   count(m.id) filter(where m.status='sent') sent,
   coalesce((select jsonb_object_agg(rev.currency,rev.total) from (
     select i.currency,sum(i.total) total from public.workspace_marketing_messages mm
     join public.workspace_marketing_events ee on ee.workspace_id=mm.workspace_id and ee.message_id=mm.id and ee.event_type='attributed'
     join public.invoices i on i.workspace_id=ee.workspace_id and i.id=ee.invoice_id
     where mm.workspace_id=w and mm.campaign_id=p_campaign and mm.variant_id=x.id group by i.currency
   ) rev),'{}'::jsonb) revenue
   from public.workspace_marketing_variants x
   left join public.workspace_marketing_messages m on m.workspace_id=w and m.variant_id=x.id and m.campaign_id=p_campaign
   where x.workspace_id=w and x.experiment_id in (select id from public.workspace_marketing_experiments where workspace_id=w and campaign_id=p_campaign)
   group by x.id,x.variant_key) v;
 return jsonb_build_object('messages',coalesce(statuses,'{}'),'attributed_revenue',coalesce(amounts,'{}'),'variants',coalesce(variants,'[]'::jsonb));
end; $function$;

CREATE OR REPLACE FUNCTION public.main_workspace_pipeline_report(p_workspace text, p_pipeline uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare result jsonb;
begin
 if auth.uid() is null or not business_access.pipeline_permission(p_workspace,'crm.pipeline.read') then raise exception using errcode='42501',message='pipeline_access_denied'; end if;
 with dataset as (
 select d.lead_id,l.name,l.value,l.currency_code,l.owner_id,d.pipeline_id,p.name as pipeline,d.stage,d.expected_close,d.probability,d.lost_reason,d.updated_at,
 s->>'kind' as kind,
 case when s->>'kind'='open' and d.expected_close<current_date then 'overdue'
      when s->>'kind'='open' and d.updated_at<now()-interval '14 days' then 'stagnant' else null end as risk,
 least(100,coalesce((p.scoring->>'email')::int,0)*(nullif(l.email,'') is not null)::int+
 coalesce((p.scoring->>'phone')::int,0)*(nullif(l.phone,'') is not null)::int+
 coalesce((p.scoring->>'company')::int,0)*(nullif(l.company,'') is not null)::int+
 coalesce((p.scoring->>'requirement')::int,0)*(nullif(l.requirement,'') is not null)::int+
 coalesce((p.scoring->>'value')::int,0)*(l.value>0)::int+
 coalesce((p.scoring->>'followup')::int,0)*(l.next_follow_up_at is not null)::int) as score
 from public.workspace_sales_deals d join public.leads l on (d.workspace_id,d.lead_id)=(l.workspace_id,l.id)
 join public.workspace_sales_pipelines p on (p.workspace_id,p.id)=(d.workspace_id,d.pipeline_id)
 cross join lateral jsonb_array_elements(p.stages) s
 where d.workspace_id=p_workspace and (p_pipeline is null or d.pipeline_id=p_pipeline) and s->>'name'=d.stage
 ), totals as (
 select currency_code,sum(value*probability/100) filter(where kind='open') as weighted,count(*) as deals from dataset group by currency_code
 ), people as (
 select owner_id,currency_code,count(*) as deals,coalesce(sum(value*probability/100) filter(where kind='open'),0) as weighted from dataset group by owner_id,currency_code
 ), losses as (select lost_reason,count(*) as deals from dataset where kind='lost' group by lost_reason)
 select jsonb_build_object('currencies',coalesce((select jsonb_agg(to_jsonb(t)) from totals t),'[]'),
 'owners',coalesce((select jsonb_agg(to_jsonb(t)) from people t),'[]'),
 'losses',coalesce((select jsonb_agg(to_jsonb(t)) from losses t),'[]'),
 'deals',coalesce((select jsonb_agg(to_jsonb(t) order by t.probability desc,t.expected_close nulls last) from dataset t),'[]')) into result;
 return result;
end;
$function$;

commit;