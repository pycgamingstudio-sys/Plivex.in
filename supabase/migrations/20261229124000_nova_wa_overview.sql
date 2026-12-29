begin;

-- Same workspace-currency filters as get_nova_overview. No names or row IDs
-- leave the database. Never accept a client-supplied workspace or actor.
create function public.main_workspace_wa_overview(link_key uuid,event_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  identity_result jsonb;
  w text;
  u uuid;
  member_role text;
  currency_key text;
  result jsonb;
begin
  identity_result := public.main_workspace_wa_identity(link_key,event_key);
  if (identity_result->>'ok') is distinct from 'true' then return null; end if;
  w := identity_result #>> '{actor,workspace_id}';
  u := (identity_result #>> '{actor,user_id}')::uuid;
  member_role := identity_result #>> '{actor,role}';
  if member_role is null or member_role not in ('admin','manager','accountant')
    or public.main_workspace_user_has_permission(w,u,'invoice.read') is not true
    or not exists(select 1 from public.nova_wa_events e where e.id=event_key
      and e.deleted_at is null and e.replied_at is null) then return null; end if;
  select currency_code into currency_key from public.workspace_settings where workspace_id=w;
  if currency_key is null or currency_key !~ '^[A-Z]{3}$' then return null; end if;
  select jsonb_build_object('role',member_role,'currency',currency_key,'asOf',current_date,
    'issued',coalesce(sum(total) filter(where issue_date between date_trunc('month',current_date)::date and current_date
      and lower(coalesce(status,'')) not in ('cancelled','canceled','void','written_off')),0)::text,
    'pending',count(*) filter(where lower(coalesce(status,'')) not in ('paid','cancelled','canceled','void','written_off')),
    'overdue',count(*) filter(where lower(coalesce(status,'')) not in ('paid','cancelled','canceled','void','written_off') and due_date<current_date))
  into result from public.invoices
  where workspace_id=w and not coalesce(is_draft,false) and lower(coalesce(status,''))<>'draft'
    and (currency is null or currency=currency_key);
  if member_role in ('admin','manager') then
    result := result || jsonb_build_object('lowStock',(select count(*) from public.stock
      where workspace_id=w and coalesce(low_stock,5)>0 and quantity<=coalesce(low_stock,5)));
  end if;
  return result;
end $$;
revoke all on function public.main_workspace_wa_overview(uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_overview(uuid,uuid) to service_role;

-- Preserve lease/retry behavior. Recheck sensitive replies on stage AND claim.
create or replace function public.main_workspace_wa_reply(sender text, event_key text, operation text, content jsonb default null, lease uuid default null)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare e public.nova_wa_events%rowtype; active_role public.app_role;
begin
 select * into e from public.nova_wa_events x where x.event_hash=event_key and x.sender_hash=sender for update;
 if not found or e.deleted_at is not null then return null; end if;
 if operation in ('finish','release') then
  if e.reply_lease is distinct from lease or lease is null then return null; end if;
  update public.nova_wa_events set reply_lease=null,reply_lease_until=null,
   replied_at=case when operation='finish' then now() else replied_at end,
   reply_payload=case when operation='finish' then null else reply_payload end,updated_at=now() where id=e.id;
  return jsonb_build_object('ok',true);
 end if;
 if operation not in ('stage','claim') or e.replied_at is not null or e.created_at<=now()-interval '23 hours' then return null; end if;
 if e.kind='accepted' then
  select m.role into active_role from public.nova_wa_links l join public.workspace_members m
   on m.workspace_id=l.workspace_id and m.user_id=l.created_by and m.status='active'
   where l.sender_hash=sender and l.workspace_id=e.workspace_id and l.created_by=e.created_by
    and l.state='linked' and l.expires_at>now()
    and public.main_workspace_wa_entitled(l.workspace_id)
    and public.main_workspace_user_can_access_scope(l.workspace_id,l.created_by,'workspace','*');
  if active_role is null or (e.reply_payload is not null and active_role is distinct from e.reply_role) then return null; end if;
 elsif e.kind not in ('link_rejected','link_review','unknown_reply') then return null;
 end if;
 if e.reply_lease_until>now() then return jsonb_build_object('busy',true); end if;
 if e.reply_payload is null and operation='stage' and content is not null then
  e.reply_payload:=content;
 end if;
 if e.reply_payload is null then return null; end if;
 -- Read replies are reauthorized on every attempt, including after a local role override.
 if e.reply_payload->>'permission'='tasks.read' and (e.kind<>'accepted' or
  not public.main_workspace_user_has_permission(e.workspace_id,e.created_by,'tasks.read')) then return null; end if;
 if e.reply_payload->>'permission'='nova.overview' and (
    e.kind is distinct from 'accepted' or active_role is null or
    active_role::text not in ('admin','manager','accountant') or
    e.created_at<=now()-interval '5 minutes' or
    public.main_workspace_user_has_permission(e.workspace_id,e.created_by,'invoice.read') is not true
    or e.reply_payload->>'overview_role' is distinct from active_role::text
 ) then return null; end if;
 e.reply_lease:=gen_random_uuid();
 update public.nova_wa_events set reply_payload=e.reply_payload,reply_lease=e.reply_lease,
  reply_lease_until=now()+interval '15 seconds',reply_role=active_role,updated_at=now() where id=e.id;
 return jsonb_build_object('lease',e.reply_lease,'content',e.reply_payload - 'permission' - 'overview_role');
end $$;
revoke all on function public.main_workspace_wa_reply(text,text,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_reply(text,text,text,jsonb,uuid) to service_role;

commit;
