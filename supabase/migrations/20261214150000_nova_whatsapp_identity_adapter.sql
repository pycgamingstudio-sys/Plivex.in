begin;

-- Resolve WhatsApp identity only from a Meta-verified, recently accepted event
-- and its still-active linked sender. This RPC is deliberately service-only.
create function public.main_workspace_wa_identity(link_key uuid, event_key uuid)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  l public.nova_wa_links%rowtype;
  active_role public.app_role;
begin
  select x.* into l
  from public.nova_wa_links x
  join public.nova_wa_events e
    on e.id=event_key
   and e.sender_hash=x.sender_hash
   and e.workspace_id=x.workspace_id
   and e.created_by=x.created_by
   and e.kind='accepted'
   and e.counted
   and e.created_at>now()-interval '5 minutes'
  join public.workspace_members m
    on m.workspace_id=x.workspace_id
   and m.user_id=x.created_by
   and m.status='active'
  where x.id=link_key
    and x.state='linked'
    and x.expires_at>now()
  for share of x, e, m;

  if not found then
    return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
  end if;

  select m.role into active_role
  from public.workspace_members m
  where m.workspace_id=l.workspace_id and m.user_id=l.created_by and m.status='active';

  if active_role is null
    or not public.main_workspace_wa_entitled(l.workspace_id)
    or not public.main_workspace_user_can_access_scope(l.workspace_id,l.created_by,'workspace','*') then
    return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
  end if;

  return jsonb_build_object(
    'ok',true,
    'actor',jsonb_build_object(
      'verified',true,
      'user_id',l.created_by,
      'workspace_id',l.workspace_id,
      'role',active_role::text,
      'permissions','[]'::jsonb,
      'entitlements',jsonb_build_array('nova.whatsapp'),
      'provenance','meta_hmac+linked_sender_event',
      'expires_at',least(l.expires_at,now()+interval '60 seconds')
    )
  );
end
$$;

revoke all on function public.main_workspace_wa_identity(uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_identity(uuid,uuid) to service_role;

commit;
