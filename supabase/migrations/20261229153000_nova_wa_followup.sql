begin;
-- Only the report type is retained with an existing event. No message text or figures.
alter table public.nova_wa_events add column nova_read_topic text
  check(nova_read_topic in ('brief','growth'));
create function public.main_workspace_wa_topic(link_key uuid,event_key uuid,topic text default null)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  identity_result jsonb;
  previous_topic text;
begin
  identity_result := public.main_workspace_wa_identity(link_key,event_key);
  if identity_result->>'ok' is distinct from 'true' then return null; end if;
  if topic is not null then
    if topic not in ('brief','growth') then return null; end if;
    update public.nova_wa_events set nova_read_topic=topic
      where id=event_key and deleted_at is null and replied_at is null;
    return null;
  end if;
  select case when prior.replied_at is not null then prior.nova_read_topic end into previous_topic
  from public.nova_wa_events curr
  join public.nova_wa_links l on l.id=link_key
  join public.nova_wa_events prior on prior.sender_hash=curr.sender_hash
    and prior.workspace_id=curr.workspace_id and prior.created_by=curr.created_by
    and prior.created_at<curr.created_at and prior.created_at>=l.created_at
    and prior.created_at>now()-interval '15 minutes'
  where curr.id=event_key and curr.deleted_at is null and curr.replied_at is null
    and prior.kind='accepted' and prior.counted and prior.deleted_at is null
  order by prior.created_at desc,prior.id desc limit 1;
  return previous_topic;
end $$;
revoke all on function public.main_workspace_wa_topic(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_topic(uuid,uuid,text) to service_role;
commit;
