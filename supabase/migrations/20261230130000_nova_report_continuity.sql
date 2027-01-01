begin;
-- Only fixed report categories. Never persist an amount, transcript, approval or recipient.
alter table public.nova_wa_links add column app_report text,
 add column app_report_at timestamptz, add column wa_report text, add column wa_report_at timestamptz;
create function public.nova_report_continuity(w text, actor uuid, link_key uuid, event_key uuid, operation text, topic text)
returns text language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  l public.nova_wa_links%rowtype;
  identity_result jsonb;
  app boolean := link_key is null and event_key is null;
begin
  if app then
    if actor is null or w is null then return null; end if;
  else
    if actor is not null or w is not null or link_key is null or event_key is null then return null; end if;
    identity_result := public.main_workspace_wa_identity(link_key,event_key);
    if identity_result->>'ok' is distinct from 'true' or not exists(
      select 1 from public.nova_wa_events e where e.id=event_key and e.deleted_at is null and e.replied_at is null
    ) then return null; end if;
    actor := (identity_result #>> '{actor,user_id}')::uuid;
    w := identity_result #>> '{actor,workspace_id}';
  end if;
  select x.* into l from public.nova_wa_links x
    join public.workspace_members m on m.workspace_id=x.workspace_id and m.user_id=x.created_by
    where x.workspace_id=w and x.created_by=actor and (app or x.id=link_key)
    and x.state='linked' and x.deleted_at is null and x.expires_at>now()
    and m.status='active' and m.role=x.role_at_request and m.role::text in ('admin','accountant','manager');
  if not found then return null; end if;
  if operation='clear' then
    update public.nova_wa_links set app_report=null,app_report_at=null,wa_report=null,wa_report_at=null where id=l.id;
    return 'cleared';
  end if;
  if public.main_workspace_wa_entitled(w) is not true or
     public.main_workspace_user_can_access_scope(w,actor,'workspace','*') is not true or
     public.main_workspace_user_has_permission(w,actor,'invoice.read') is not true then return null; end if;
  if operation='resume' then
    if app and l.wa_report_at>now()-interval '15 minutes' then return l.wa_report; end if;
    if not app and l.app_report_at>now()-interval '15 minutes' then return l.app_report; end if;
  elsif operation='remember' and topic in ('due','due7','due30','due90','priorities','round') then
    if app then
      update public.nova_wa_links set app_report=topic,app_report_at=now() where id=l.id and state='linked';
    else
      update public.nova_wa_links set wa_report=topic,wa_report_at=now() where id=l.id and state='linked';
    end if;
    return topic;
  end if;
  return null;
end $$;
revoke all on function public.nova_report_continuity(text,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.nova_report_continuity(text,uuid,uuid,uuid,text,text) to service_role;
commit;
