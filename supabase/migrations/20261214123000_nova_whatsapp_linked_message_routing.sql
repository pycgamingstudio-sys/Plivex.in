-- A linked WhatsApp sender may resend the original "Hello LINK <code>" text.
-- Once linked, that text is an ordinary inbound message, not a second link attempt.
-- Keep the existing sender/workspace checks, quotas and idempotency unchanged.
CREATE OR REPLACE FUNCTION public.main_workspace_wa_receive(
  sender text,
  event_key text,
  operation text,
  digest text,
  mask text,
  is_media boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  row_link public.nova_wa_links%rowtype;
  id_event uuid;
  used int;
  media_used int;
begin
  if sender !~ '^[a-f0-9]{64}$' or event_key !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(sender, 142));

  insert into public.nova_wa_events(sender_hash, event_hash, kind)
  values(sender, event_key, 'received')
  on conflict(event_hash) do nothing
  returning id into id_event;

  if id_event is null then
    return null;
  end if;

  -- A linked sender repeating the original code is ordinary chat. However,
  -- a different user's still-valid one-time code must enter review so confirm
  -- can explicitly reject linking a number already owned by another user.
  if operation = 'link' and (
    not exists (
      select 1
      from public.nova_wa_links l
      where l.sender_hash = sender
        and l.state = 'linked'
        and l.expires_at > now()
        and exists (
          select 1
          from public.workspace_members m
          where m.workspace_id = l.workspace_id
            and m.user_id = l.created_by
            and m.status = 'active'
        )
        and public.main_workspace_wa_entitled(l.workspace_id)
    )
    or exists (
      select 1
      from public.nova_wa_links pending
      where pending.code_hash = digest
        and pending.state = 'waiting'
        and pending.expires_at > now()
    )
  ) then
    if (
      select count(*)
      from public.nova_wa_events
      where sender_hash = sender
        and kind in ('link_rejected', 'link_review')
        and created_at > now() - interval '1 hour'
    ) >= 5 then
      return null;
    end if;

    update public.nova_wa_links l
    set state = 'review',
        sender_hash = sender,
        masked_number = mask,
        code_hash = null,
        updated_at = now()
    where code_hash = digest
      and l.state = 'waiting'
      and l.expires_at > now()
      and exists (
        select 1
        from public.workspace_members m
        where m.workspace_id = l.workspace_id
          and m.user_id = l.created_by
          and m.status = 'active'
          and m.role = l.role_at_request
      )
      and public.main_workspace_wa_entitled(l.workspace_id)
    returning * into row_link;

    update public.nova_wa_events
    set kind = case when row_link.id is null then 'link_rejected' else 'link_review' end,
        workspace_id = row_link.workspace_id,
        created_by = row_link.created_by
    where id = id_event;

    return jsonb_build_object(
      'kind',
      case when row_link.id is null then 'invalid_link' else 'confirm_in_app' end
    );
  end if;

  select *
  into row_link
  from public.nova_wa_links
  where sender_hash = sender
    and state = 'linked';

  if row_link.id is null
    or row_link.expires_at <= now()
    or not exists (
      select 1
      from public.workspace_members m
      where m.workspace_id = row_link.workspace_id
        and m.user_id = row_link.created_by
        and m.status = 'active'
    )
    or not public.main_workspace_wa_entitled(row_link.workspace_id)
  then
    if row_link.id is not null then
      update public.nova_wa_links
      set state = 'revoked',
          updated_at = now(),
          deleted_at = now()
      where id = row_link.id;
    end if;

    if exists (
      select 1
      from public.nova_wa_events
      where sender_hash = sender
        and kind = 'unknown_reply'
        and created_at > now() - interval '1 hour'
    ) then
      return null;
    end if;

    update public.nova_wa_events
    set kind = 'unknown_reply'
    where id = id_event;

    return jsonb_build_object('kind', 'unknown');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(row_link.workspace_id, 143));

  select count(*), count(*) filter (where media)
  into used, media_used
  from public.nova_wa_events
  where workspace_id = row_link.workspace_id
    and counted
    and created_at >= date_trunc('day', now(), 'UTC');

  update public.nova_wa_events
  set workspace_id = row_link.workspace_id,
      created_by = row_link.created_by,
      media = is_media,
      counted = (used < 60 and (not is_media or media_used < 8)),
      kind = case
        when used >= 60 or (is_media and media_used >= 8) then 'quota_denied'
        else 'accepted'
      end
  where id = id_event;

  if used >= 60 or (is_media and media_used >= 8) then
    return null;
  end if;

  return jsonb_build_object(
    'kind', 'linked',
    'link', row_link.id,
    'event', id_event
  );
end;
$function$;
