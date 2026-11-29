-- Stage 2: branch membership and row-level branch boundaries for Global operational records.
begin;

create table if not exists global.workspace_branch_members (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 branch_id uuid not null,
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'active' check(status in ('active','inactive')),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,branch_id,user_id),
 foreign key(workspace_id,branch_id) references global.workspace_branches(workspace_id,id) on delete cascade
);
create index if not exists workspace_branch_members_user_idx
 on global.workspace_branch_members(workspace_id,user_id,status);
alter table global.workspace_branch_members enable row level security;
drop policy if exists workspace_branch_members_read on global.workspace_branch_members;
create policy workspace_branch_members_read on global.workspace_branch_members
 for select to authenticated using(
  global.is_workspace_member(workspace_id) and
  (user_id=auth.uid() or global.is_workspace_admin(workspace_id))
 );
drop policy if exists workspace_branch_members_admin_write on global.workspace_branch_members;
create policy workspace_branch_members_admin_write on global.workspace_branch_members
 for all to authenticated using(global.is_workspace_admin(workspace_id))
 with check(global.is_workspace_admin(workspace_id));
grant select,insert,update,delete on global.workspace_branch_members to authenticated;
grant all on global.workspace_branch_members to service_role;

create or replace function global.has_branch_access(p_workspace_id uuid,p_branch_id uuid,p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path=pg_catalog,global as $function$
 select exists(
  select 1 from global.workspace_members wm
  where wm.workspace_id=p_workspace_id and wm.user_id=p_user_id and wm.status='active'
   and (
    p_branch_id is null
    or wm.role in ('owner','admin')
    or exists(select 1 from global.workspace_branches b where b.workspace_id=p_workspace_id
      and b.id=p_branch_id and b.status='active')
     and exists(select 1 from global.workspace_branch_members bm
      where bm.workspace_id=p_workspace_id and bm.branch_id=p_branch_id
       and bm.user_id=p_user_id and bm.status='active')
   )
 );
$function$;
revoke all on function global.has_branch_access(uuid,uuid,uuid) from public,anon;
grant execute on function global.has_branch_access(uuid,uuid,uuid) to authenticated,service_role;

create or replace function public.global_set_branch_member(
 p_user_id uuid,p_workspace_id uuid,p_branch_id uuid,p_target_user_id uuid,p_active boolean
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global,public as $function$
declare v_role text;v_id uuid;
begin
 if p_user_id is null or p_workspace_id is null or p_branch_id is null or p_target_user_id is null or p_active is null then
  return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=p_user_id and status='active';
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if not exists(select 1 from global.workspace_members where workspace_id=p_workspace_id
  and user_id=p_target_user_id and status='active') then
  return jsonb_build_object('ok',false,'reason','member_not_found');
 end if;
 if not exists(select 1 from global.workspace_branches where workspace_id=p_workspace_id and id=p_branch_id and status='active') then
  return jsonb_build_object('ok',false,'reason','branch_not_found');
 end if;
 insert into global.workspace_branch_members(workspace_id,branch_id,user_id,status,created_by)
 values(p_workspace_id,p_branch_id,p_target_user_id,case when p_active then 'active' else 'inactive' end,p_user_id)
 on conflict(workspace_id,branch_id,user_id) do update set status=excluded.status,updated_at=now()
 returning id into v_id;
 insert into global.audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_user_id,'branch.membership.updated','workspace_branch_member',v_id::text,
  jsonb_build_object('branch_id',p_branch_id,'user_id',p_target_user_id,'active',p_active));
 return jsonb_build_object('ok',true,'membership_id',v_id);
end;$function$;
revoke all on function public.global_set_branch_member(uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.global_set_branch_member(uuid,uuid,uuid,uuid,boolean) to service_role;

create or replace function global.enforce_branch_assignment()
returns trigger language plpgsql security definer set search_path=pg_catalog,global as $function$
begin
 if new.branch_id is null then return new; end if;
 if auth.role()='service_role' then return new; end if;
 if not global.has_branch_access(new.workspace_id,new.branch_id,auth.uid()) then
  raise exception using errcode='42501',message='branch_access_denied';
 end if;
 return new;
end;$function$;
revoke all on function global.enforce_branch_assignment() from public,anon,authenticated;

do $$
declare t text;
begin
 foreach t in array array[
  'clients','crm_activities','crm_leads','expenses','inventory_batches','invoices',
  'purchase_bills','purchase_orders','purchase_receipt_items','purchase_receipts',
  'sales_orders','stock_levels','suppliers','warehouse_stock_levels',
  'warehouse_stock_movements','warehouses'
 ] loop
  execute format('alter table global.%I add column if not exists branch_id uuid',t);
  execute format('alter table global.%I add constraint %I foreign key(workspace_id,branch_id) references global.workspace_branches(workspace_id,id) on delete restrict',
    t,t||'_workspace_branch_fkey');
  execute format('drop policy if exists %I on global.%I',t||'_branch_scope_restrict',t);
  execute format('create policy %I on global.%I as restrictive for all to authenticated using(global.has_branch_access(workspace_id,branch_id,auth.uid())) with check(global.has_branch_access(workspace_id,branch_id,auth.uid()))',t||'_branch_scope_restrict',t);
  execute format('drop trigger if exists %I on global.%I',t||'_branch_assignment_guard',t);
  execute format('create trigger %I before insert or update of branch_id on global.%I for each row execute function global.enforce_branch_assignment()',t||'_branch_assignment_guard',t);
 end loop;
end $$;

commit;
