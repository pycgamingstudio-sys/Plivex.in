-- Main-workspace RBAC and scalable team-directory regression probe.
-- Run as database owner after migrations. All mutations are rolled back.

begin;

do $catalog$
declare
  v_team_page oid := to_regprocedure('public.main_workspace_team_page(integer,timestamptz,uuid)');
  v_atomic_change oid := to_regprocedure('public.manage_main_workspace_member_atomic(uuid,text,uuid,uuid,text,public.app_role,text)');
begin
  if v_team_page is null or v_atomic_change is null then
    raise exception 'TEAM_RBAC_FUNCTIONS_MISSING';
  end if;

  if not exists (select 1 from pg_indexes where schemaname='public' and indexname='workspace_members_workspace_user_active_uidx')
    or not exists (select 1 from pg_indexes where schemaname='public' and indexname='workspace_members_team_page_idx')
    or not exists (select 1 from pg_indexes where schemaname='public' and indexname='workspace_members_workspace_status_user_idx') then
    raise exception 'TEAM_RBAC_INDEXES_MISSING';
  end if;

  if exists (
    select 1 from public.workspace_members
    where user_id is not null and status in ('accepted','active')
    group by workspace_id,user_id having count(*) > 1
  ) then
    raise exception 'DUPLICATE_ACTIVE_WORKSPACE_MEMBERSHIP';
  end if;

  if not has_function_privilege('authenticated',v_team_page,'EXECUTE')
    or has_function_privilege('anon',v_team_page,'EXECUTE') then
    raise exception 'TEAM_PAGE_RPC_GRANTS_INVALID';
  end if;

  if not has_function_privilege('service_role',v_atomic_change,'EXECUTE')
    or has_function_privilege('authenticated',v_atomic_change,'EXECUTE')
    or has_function_privilege('anon',v_atomic_change,'EXECUTE') then
    raise exception 'ATOMIC_MEMBER_RPC_GRANTS_INVALID';
  end if;

  if exists (
    select 1 from pg_proc p
    where p.oid in (v_team_page,v_atomic_change)
      and (
        not p.prosecdef
        or not exists (
          select 1 from unnest(coalesce(p.proconfig,array[]::text[])) as cfg(setting)
          where setting like 'search_path=%'
        )
      )
  ) then
    raise exception 'TEAM_RBAC_DEFINER_SEARCH_PATH_NOT_PINNED';
  end if;
end;
$catalog$;

do $fixtures$
declare
  v_actor uuid;
  v_workspace text;
  v_owner uuid;
  v_invite uuid;
begin
  select p.id,p.workspace_id,m.owner_id,invite.id
    into v_actor,v_workspace,v_owner,v_invite
  from public.profiles p
  join public.workspace_members m
    on m.workspace_id=p.workspace_id and m.user_id=p.id
   and m.status='active' and m.role='admin'
  left join lateral (
    select x.id
    from public.workspace_members x
    where x.workspace_id=m.workspace_id
      and x.owner_id=m.owner_id
      and x.status='invited'
      and x.user_id is null
    order by x.created_at,x.id
    limit 1
  ) invite on true
  where p.role='admin'
  order by p.created_at,p.id
  limit 1;

  if v_actor is null or v_workspace is null or v_owner is null then
    perform set_config('test.rbac_has_fixture','false',true);
    perform set_config('test.rbac_has_invite','false',true);
    return;
  end if;

  perform set_config('test.rbac_has_fixture','true',true);
  perform set_config('test.rbac_has_invite',(v_invite is not null)::text,true);
  perform set_config('test.rbac_actor',v_actor::text,true);
  perform set_config('test.rbac_workspace',v_workspace,true);
  perform set_config('test.rbac_owner',v_owner::text,true);
  if v_invite is not null then
    perform set_config('test.rbac_member',v_invite::text,true);
  end if;
end;
$fixtures$;

-- Exercise the authenticated, membership-checked keyset directory.
select set_config('request.jwt.claim.sub',coalesce(current_setting('test.rbac_actor',true),''),true);
set local role authenticated;
select set_config(
  'test.rbac_first_page',
  case when current_setting('test.rbac_has_fixture')='true'
    then public.main_workspace_team_page(1,null,null)::text
    else 'null' end,
  true
);
select set_config(
  'test.rbac_second_page',
  case
    when current_setting('test.rbac_first_page')::jsonb->'nextCursor' is not null
      and current_setting('test.rbac_first_page')::jsonb->'nextCursor' <> 'null'::jsonb
    then public.main_workspace_team_page(
      1,
      (current_setting('test.rbac_first_page')::jsonb->'nextCursor'->>'createdAt')::timestamptz,
      (current_setting('test.rbac_first_page')::jsonb->'nextCursor'->>'id')::uuid
    )::text
    else 'null'
  end,
  true
);
reset role;

-- Exercise both membership mutation paths on an invited fixture when available.
select set_config('request.jwt.claim.role','service_role',true);
set local role service_role;
select set_config(
  'test.rbac_change_result',
  case when current_setting('test.rbac_has_invite')='true'
    then public.manage_main_workspace_member_atomic(
      current_setting('test.rbac_actor')::uuid,
      current_setting('test.rbac_workspace'),
      current_setting('test.rbac_owner')::uuid,
      current_setting('test.rbac_member')::uuid,
      'changeRole',
      'accountant'::public.app_role,
      gen_random_uuid()::text
    )::text
    else 'null' end,
  true
);
select set_config(
  'test.rbac_remove_result',
  case when current_setting('test.rbac_has_invite')='true'
    then public.manage_main_workspace_member_atomic(
      current_setting('test.rbac_actor')::uuid,
      current_setting('test.rbac_workspace'),
      current_setting('test.rbac_owner')::uuid,
      current_setting('test.rbac_member')::uuid,
      'remove',
      null,
      gen_random_uuid()::text
    )::text
    else 'null' end,
  true
);
reset role;

do $assertions$
declare
  v_first jsonb := current_setting('test.rbac_first_page')::jsonb;
  v_second jsonb := current_setting('test.rbac_second_page')::jsonb;
  v_changed jsonb := current_setting('test.rbac_change_result')::jsonb;
  v_removed jsonb := current_setting('test.rbac_remove_result')::jsonb;
  v_member uuid;
begin
  if current_setting('test.rbac_has_fixture')='true' then
    if jsonb_array_length(v_first->'members') <> 1
      or (v_first->>'totalMembers')::bigint < 1 then
      raise exception 'TEAM_PAGE_FIRST_PAGE_INVALID';
    end if;

    if v_first->'nextCursor' <> 'null'::jsonb then
      if jsonb_array_length(v_second->'members') <> 1
        or (v_second->'members'->0->>'id')=(v_first->'members'->0->>'id') then
        raise exception 'TEAM_PAGE_CURSOR_DID_NOT_ADVANCE';
      end if;
    end if;
  end if;

  if current_setting('test.rbac_has_invite')='true' then
    v_member := current_setting('test.rbac_member')::uuid;
    if coalesce((v_changed->>'ok')::boolean,false) is not true
      or v_changed->>'role' <> 'accountant' then
      raise exception 'ATOMIC_ROLE_CHANGE_FAILED: %',v_changed;
    end if;
    if coalesce((v_removed->>'ok')::boolean,false) is not true
      or v_removed->>'status' <> 'removed' then
      raise exception 'ATOMIC_MEMBER_REMOVAL_FAILED: %',v_removed;
    end if;
    if not exists (
      select 1 from public.workspace_members
      where id=v_member and status='removed' and role='accountant'
    ) then
      raise exception 'ATOMIC_MEMBER_STATE_NOT_PERSISTED_INSIDE_TRANSACTION';
    end if;
  end if;
end;
$assertions$;

rollback;
