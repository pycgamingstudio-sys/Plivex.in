-- Enterprise team membership integrity, atomic role changes, and keyset-paginated directory.
begin;

do $preflight$
begin
  if exists (
    select 1
    from public.workspace_members
    where user_id is not null
      and status in ('accepted','active')
    group by workspace_id,user_id
    having count(*) > 1
  ) then
    raise exception 'RBAC_HARDENING_STOPPED_DUPLICATE_ACTIVE_MEMBERSHIPS';
  end if;

  if exists (
    select 1
    from public.workspace_members m
    where m.status='active'
      and m.user_id is not null
      and not exists (
        select 1 from public.profiles p
        where p.id=m.user_id and p.workspace_id=m.workspace_id
          and p.role=m.role
      )
  ) then
    raise exception 'RBAC_HARDENING_STOPPED_PROFILE_MEMBERSHIP_MISMATCH';
  end if;
end;
$preflight$;

-- A user can have at most one accepted/active membership in a given main workspace.
create unique index if not exists workspace_members_workspace_user_active_uidx
  on public.workspace_members(workspace_id,user_id)
  where user_id is not null and status in ('accepted','active');

-- Supports stable keyset team pages and active-member quota counts.
create index if not exists workspace_members_team_page_idx
  on public.workspace_members(workspace_id,owner_id,created_at,id)
  where status <> 'removed';

create index if not exists workspace_members_workspace_status_user_idx
  on public.workspace_members(workspace_id,status,user_id)
  where user_id is not null;

create or replace function public.main_workspace_team_page(
  p_limit integer default 100,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid := auth.uid();
  v_workspace_id text;
  v_profile_role public.app_role;
  v_owner_id uuid;
  v_limit integer;
  v_members jsonb := '[]'::jsonb;
  v_counts jsonb;
  v_total bigint := 0;
  v_teammates bigint := 0;
  v_has_more boolean := false;
  v_last_created_at timestamptz;
  v_last_id uuid;
  v_next_cursor jsonb := null;
  v_role_counts jsonb;
  v_pending bigint := 0;
  v_accepted bigint := 0;
  v_active bigint := 0;
begin
  if v_user_id is null then
    raise exception using errcode='42501', message='AUTH_REQUIRED';
  end if;

  select p.workspace_id,p.role
    into v_workspace_id,v_profile_role
  from public.profiles p
  where p.id=v_user_id;

  if v_workspace_id is null or v_profile_role <> 'admin' then
    raise exception using errcode='42501', message='TEAM_ADMIN_REQUIRED';
  end if;

  select m.owner_id into v_owner_id
  from public.workspace_members m
  where m.workspace_id=v_workspace_id
    and m.user_id=v_user_id
    and m.status='active'
    and m.role='admin'
  limit 1;

  if v_owner_id is null or not exists (
    select 1
    from public.workspace_members owner_member
    where owner_member.workspace_id=v_workspace_id
      and owner_member.owner_id=v_owner_id
      and owner_member.user_id=v_owner_id
      and owner_member.role='admin'
      and owner_member.status='active'
  ) then
    raise exception using errcode='42501', message='ACTIVE_WORKSPACE_ADMIN_MEMBERSHIP_REQUIRED';
  end if;

  if p_limit is null then
    v_limit := 100;
  elsif p_limit < 1 or p_limit > 200 then
    raise exception using errcode='22023', message='TEAM_PAGE_LIMIT_OUT_OF_RANGE';
  else
    v_limit := p_limit;
  end if;

  if (p_cursor_created_at is null) <> (p_cursor_id is null) then
    raise exception using errcode='22023', message='INVALID_TEAM_PAGE_CURSOR';
  end if;

  select
    count(*),
    count(*) filter (where m.user_id is distinct from v_owner_id),
    count(*) filter (where m.role='admin'),
    count(*) filter (where m.role='manager'),
    count(*) filter (where m.role='employee'),
    count(*) filter (where m.role='storekeeper'),
    count(*) filter (where m.role='accountant'),
    count(*) filter (where m.status='invited'),
    count(*) filter (where m.status='active' and m.user_id is distinct from v_owner_id),
    count(*) filter (where m.status='active')
  into
    v_total,v_teammates,
    v_role_counts,v_role_counts,v_role_counts,v_role_counts,v_role_counts,
    v_pending,v_accepted,v_active
  from public.workspace_members m
  where m.workspace_id=v_workspace_id
    and m.owner_id=v_owner_id
    and m.status <> 'removed';

  -- Build the requested page plus one look-ahead row to determine nextCursor.
  with page_rows as (
    select
      m.id,m.membership_key,m.workspace_id,m.owner_id,m.user_id,m.name,m.email,
      m.role,m.status,m.invited_at,m.accepted_at,m.activated_at,m.removed_at,
      m.invite_delivery,m.revision,m.created_at,m.updated_at,
      row_number() over(order by m.created_at,m.id) as page_row
    from (
      select *
      from public.workspace_members
      where workspace_id=v_workspace_id
        and owner_id=v_owner_id
        and status <> 'removed'
        and (
          p_cursor_created_at is null
          or (created_at,id) > (p_cursor_created_at,p_cursor_id)
        )
      order by created_at,id
      limit v_limit + 1
    ) m
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id',id,'membership_key',membership_key,'workspace_id',workspace_id,
          'owner_id',owner_id,'user_id',user_id,'name',name,'email',email,
          'role',role,'status',status,'invited_at',invited_at,'accepted_at',accepted_at,
          'activated_at',activated_at,'removed_at',removed_at,'invite_delivery',invite_delivery,
          'revision',revision,'created_at',created_at,'updated_at',updated_at,
          'isOwner',(user_id=v_owner_id)
        ) order by created_at,id
      ) filter(where page_row <= v_limit),
      '[]'::jsonb
    ),
    count(*) > v_limit
  into v_members,v_has_more
  from page_rows;

  if v_has_more then
    select q.created_at,q.id
      into v_last_created_at,v_last_id
    from (
      select created_at,id
      from public.workspace_members
      where workspace_id=v_workspace_id
        and owner_id=v_owner_id
        and status <> 'removed'
        and (
          p_cursor_created_at is null
          or (created_at,id) > (p_cursor_created_at,p_cursor_id)
        )
      order by created_at,id
      limit v_limit
    ) q
    order by q.created_at desc,q.id desc
    limit 1;

    v_next_cursor := jsonb_build_object(
      'createdAt',v_last_created_at,
      'id',v_last_id
    );
  end if;

  select jsonb_build_object(
    'admin',count(*) filter(where role='admin'),
    'manager',count(*) filter(where role='manager'),
    'employee',count(*) filter(where role='employee'),
    'storekeeper',count(*) filter(where role='storekeeper'),
    'accountant',count(*) filter(where role='accountant'),
    'pending',count(*) filter(where status='invited'),
    'accepted',count(*) filter(where status='active' and user_id is distinct from v_owner_id),
    'active',count(*) filter(where status='active')
  )
  into v_counts
  from public.workspace_members
  where workspace_id=v_workspace_id
    and owner_id=v_owner_id
    and status <> 'removed';

  return jsonb_build_object(
    'schemaVersion',2,
    'workspaceId',v_workspace_id,
    'members',v_members,
    'counts',coalesce(v_counts,'{}'::jsonb),
    'totalMembers',v_total,
    'teammateCount',v_teammates,
    'nextCursor',v_next_cursor,
    'requestId',gen_random_uuid()
  );
end;
$function$;

create or replace function public.manage_main_workspace_member_atomic(
  p_actor_id uuid,
  p_workspace_id text,
  p_owner_id uuid,
  p_member_id uuid,
  p_action text,
  p_role public.app_role,
  p_event_key text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_actor_workspace_id text;
  v_actor_role public.app_role;
  v_actor_owner_id uuid;
  v_owner_member_id uuid;
  v_member public.workspace_members%rowtype;
  v_revision integer;
  v_status public.member_status;
  v_role public.app_role;
  v_action_log text;
  v_to_role text;
  v_rows integer;
  v_now timestamptz := clock_timestamp();
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED';
  end if;

  if p_actor_id is null or p_workspace_id is null or p_owner_id is null
    or p_member_id is null or p_action not in ('changeRole','remove')
    or p_event_key is null or length(p_event_key) not between 1 and 120 then
    return jsonb_build_object('ok',false,'reason','invalid_request');
  end if;

  select p.workspace_id,p.role
    into v_actor_workspace_id,v_actor_role
  from public.profiles p
  where p.id=p_actor_id
  for share;

  if v_actor_workspace_id is distinct from p_workspace_id
    or v_actor_role is distinct from 'admin'::public.app_role then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select m.owner_id into v_actor_owner_id
  from public.workspace_members m
  where m.workspace_id=p_workspace_id
    and m.user_id=p_actor_id
    and m.status='active'
    and m.role='admin'
  limit 1;

  if v_actor_owner_id is null or v_actor_owner_id is distinct from p_owner_id then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select owner_member.id into v_owner_member_id
  from public.workspace_members owner_member
  where owner_member.workspace_id=p_workspace_id
    and owner_member.owner_id=p_owner_id
    and owner_member.user_id=p_owner_id
    and owner_member.role='admin'
    and owner_member.status='active'
  limit 1;

  if v_owner_member_id is null then
    return jsonb_build_object('ok',false,'reason','workspace_owner_not_found');
  end if;

  select * into v_member
  from public.workspace_members m
  where m.id=p_member_id
    and m.workspace_id=p_workspace_id
    and m.owner_id=p_owner_id
  for update;

  if not found then
    return jsonb_build_object('ok',false,'reason','member_not_found');
  end if;

  if v_member.id=v_owner_member_id or v_member.user_id=p_owner_id then
    return jsonb_build_object('ok',false,'reason','owner_locked');
  end if;

  if v_member.status='removed' then
    return jsonb_build_object('ok',false,'reason','member_already_removed');
  end if;

  if p_action='changeRole' then
    if p_role is null or p_role not in (
      'manager'::public.app_role,
      'employee'::public.app_role,
      'storekeeper'::public.app_role,
      'accountant'::public.app_role
    ) then
      return jsonb_build_object('ok',false,'reason','invalid_role');
    end if;

    update public.workspace_members
    set role=p_role,revision=revision+1,updated_at=v_now
    where id=v_member.id
    returning revision,status,role into v_revision,v_status,v_role;

    if v_member.user_id is not null then
      update public.profiles
      set role=p_role,updated_at=v_now
      where id=v_member.user_id and workspace_id=p_workspace_id;
      get diagnostics v_rows = row_count;
      if v_rows <> 1 then
        raise exception using errcode='40001',message='PROFILE_SYNC_FAILED';
      end if;
    end if;

    v_action_log := 'member_role_changed';
    v_to_role := p_role::text;
  else
    update public.workspace_members
    set status='removed',removed_at=v_now,revision=revision+1,updated_at=v_now
    where id=v_member.id
    returning revision,status,role into v_revision,v_status,v_role;

    if v_member.user_id is not null then
      update public.profiles
      set role='employee',workspace_id=null,updated_at=v_now
      where id=v_member.user_id and workspace_id=p_workspace_id;
      get diagnostics v_rows = row_count;
      if v_rows <> 1 then
        raise exception using errcode='40001',message='PROFILE_SYNC_FAILED';
      end if;
    end if;

    v_action_log := 'member_removed';
    v_to_role := null;
  end if;

  insert into public.activity_logs(
    event_key,workspace_id,owner_id,member_id,actor_id,action,
    from_role,to_role,outcome,source,metadata,occurred_at,created_at,updated_at
  )
  values(
    p_event_key,p_workspace_id,p_owner_id,v_member.id,p_actor_id,v_action_log,
    v_member.role::text,v_to_role,'applied','manage-workspace-member',
    jsonb_build_object(
      'memberId',v_member.id,
      'from',v_member.role,
      'to',v_to_role,
      'revision',v_revision,
      'action',p_action
    ),
    v_now,v_now,v_now
  );

  return jsonb_build_object(
    'ok',true,
    'memberId',v_member.id,
    'action',p_action,
    'role',v_role,
    'status',v_status,
    'revision',v_revision
  );
end;
$function$;

revoke all on function public.main_workspace_team_page(integer,timestamptz,uuid) from public,anon;
grant execute on function public.main_workspace_team_page(integer,timestamptz,uuid) to authenticated;

revoke all on function public.manage_main_workspace_member_atomic(uuid,text,uuid,uuid,text,public.app_role,text) from public,anon,authenticated;
grant execute on function public.manage_main_workspace_member_atomic(uuid,text,uuid,uuid,text,public.app_role,text) to service_role;

commit;
