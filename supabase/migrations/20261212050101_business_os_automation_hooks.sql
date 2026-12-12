begin;
alter table public.workspace_settings add column business_os_automation_hooks boolean not null default true;

do $$
declare c record; expr text;
begin
 for c in select * from (values ('workspace_event_outbox','workspace_event_outbox_event_type_check'),('workspace_automation_rules','workspace_automation_rules_event_type_check')) x(tab,ck)
 loop
  select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint where conrelid=to_regclass('public.'||c.tab) and conname=c.ck;
  execute format('alter table public.%I drop constraint %I',c.tab,c.ck);
  execute format('alter table public.%I add constraint %I check ((%s) or event_type in (''business.task_created'',''business.ticket_created'',''business.contract_signed'',''business.deal_updated'',''business.campaign_queued'',''business.payroll_finalized'',''business.import_applied''))',c.tab,c.ck,expr);
 end loop;
 select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint where conrelid='public.workspace_event_outbox'::regclass and conname='workspace_event_outbox_entity_type_check';
 alter table public.workspace_event_outbox drop constraint workspace_event_outbox_entity_type_check;
 execute 'alter table public.workspace_event_outbox add constraint workspace_event_outbox_entity_type_check check ('||expr||' or entity_type=''business_activity'')';
end; $$;

-- Only the listed business actions produce events. The worker's own writes never satisfy this trigger.
create function business_access.enqueue_business_automation() returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare event_name text; recent int;
begin
 event_name:=case new.action when 'tasks.create_task' then 'business.task_created'
  when 'support.portal_ticket_created' then 'business.ticket_created'
  when 'support.create_ticket' then 'business.ticket_created'
  when 'contract.signed' then 'business.contract_signed'
  when 'crm.deal_updated' then 'business.deal_updated'
  when 'marketing.queue' then 'business.campaign_queued'
  when 'hr.finalize' then 'business.payroll_finalized'
  when 'import.apply' then 'business.import_applied' end;
 if event_name is null or not exists(select 1 from public.workspace_settings where workspace_id=new.workspace_id and business_os_automation_hooks)
 or not exists(select 1 from public.workspace_automation_rules where workspace_id=new.workspace_id and event_type=event_name and is_active) then return new;end if;
 -- Limit pending work per workspace without blocking the source business action.
 perform pg_advisory_xact_lock(hashtextextended(new.workspace_id||':business-automation',0));
 select count(*) into recent from public.workspace_event_outbox where workspace_id=new.workspace_id and entity_type='business_activity'
 and (processing_status in ('pending','processing','retrying') or created_at>now()-interval '1 minute');
 insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload,processing_status,processing_error_code)
 values(new.workspace_id,event_name,'business_activity',new.entity_id,'business-audit:'||new.id,
   jsonb_build_object('status',split_part(new.action,'.',2)),case when recent>=100 then 'dead_letter' else 'pending' end,
   case when recent>=100 then 'WORKSPACE_QUEUE_CAP' end)
 on conflict(dedupe_key) do nothing;
 return new;
end; $$;
revoke all on function business_access.enqueue_business_automation() from public,anon,authenticated;
create trigger business_audit_automation after insert on public.workspace_audit_events for each row
 when (new.action in ('tasks.create_task','support.create_ticket','support.portal_ticket_created','contract.signed','crm.deal_updated','marketing.queue','hr.finalize','import.apply'))
 execute function business_access.enqueue_business_automation();

create function business_access.cap_business_automation_rules() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if not new.is_active or new.event_type not like 'business.%' then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended(new.workspace_id||':business-automation',0));
 if (select count(*) from public.workspace_automation_rules
  where workspace_id=new.workspace_id and is_active and event_type like 'business.%' and id<>new.id)>=25 then
  raise exception 'business_automation_rule_cap';
 end if;
 return new;
end; $$;
revoke all on function business_access.cap_business_automation_rules() from public,anon,authenticated;
create trigger business_automation_rule_cap before insert or update of is_active,event_type on public.workspace_automation_rules
 for each row execute function business_access.cap_business_automation_rules();

create function public.main_workspace_automation_summary(w text,term text default '') returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not public.main_workspace_user_has_permission(w,auth.uid(),'workspace.configure')
 or not public.main_workspace_user_can_access_scope(w,auth.uid(),'workspace','*') then
  raise exception using errcode='42501',message='automation_access_denied';
 end if;
 return jsonb_build_object(
  'retrying',(select count(*) from public.workspace_event_outbox where workspace_id=w and processing_status='retrying'),
  'needs_review',(select count(*) from public.workspace_event_outbox where workspace_id=w and processing_status='dead_letter'),
  'rules',coalesce((select jsonb_agg(to_jsonb(r)) from
   (select id,name,is_active from public.workspace_automation_rules where workspace_id=w and position(lower(left(coalesce(term,''),120)) in lower(name))>0 order by name limit 8) r),'[]'));
end; $$;
revoke all on function public.main_workspace_automation_summary(text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_automation_summary(text,text) to authenticated;
commit;
