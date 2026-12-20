begin;
create function public.leave_own_workspace(actor uuid, expected_workspace text) returns boolean
language plpgsql security definer set search_path='' as $$
declare member public.workspace_members%rowtype; stamp timestamptz:=clock_timestamp();
begin
 if auth.role() is distinct from 'service_role' or actor is null or nullif(trim(expected_workspace),'') is null then raise insufficient_privilege; end if;
 select m.* into member from public.workspace_members m join public.profiles p
 on p.id=m.user_id and p.workspace_id=m.workspace_id and p.role=m.role
 where m.user_id=actor and m.workspace_id=expected_workspace and m.status='active'
 and m.owner_id<>actor and m.role in ('manager','accountant','employee','storekeeper')
 for update of m,p;
 if not found then raise insufficient_privilege;end if;
 update public.workspace_members set status='removed',removed_at=stamp,revision=revision+1,updated_at=stamp where id=member.id;
 update public.profiles set role='employee',workspace_id=null,updated_at=stamp where id=actor and workspace_id=expected_workspace;
 if not found then raise exception 'Membership changed';end if;
 insert into public.activity_logs(event_key,workspace_id,owner_id,member_id,actor_id,action,from_role,outcome,source,metadata,occurred_at,created_at,updated_at)
 values(gen_random_uuid()::text,expected_workspace,member.owner_id,member.id,actor,'member_removed',member.role::text,'applied','manage-workspace-member',
 jsonb_build_object('action','self_leave','memberId',member.id),stamp,stamp,stamp);
 return true;
end $$;
revoke all on function public.leave_own_workspace(uuid,text) from public,anon,authenticated;
grant execute on function public.leave_own_workspace(uuid,text) to service_role;
commit;
