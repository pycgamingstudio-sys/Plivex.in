-- Part 3 completion: granular Main Workspace permissions, parallel approvals,
-- immutable approval snapshots, expiry/staleness, document version/scope metadata,
-- and provider-neutral entitlement/usage foundations.
begin;

-- 1) Complete the permission vocabulary while preserving legacy keys.
create table if not exists public.workspace_permission_catalog (
  permission_key text primary key,
  label text not null,
  description text not null,
  default_roles app_role[] not null default '{}'::app_role[],
  elevated boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.workspace_permission_catalog enable row level security;
revoke all on public.workspace_permission_catalog from public, anon, authenticated;
grant select on public.workspace_permission_catalog to service_role;
grant all on public.workspace_permission_catalog to service_role;

insert into public.workspace_permission_catalog(permission_key,label,description,default_roles,elevated) values
 ('approval.request','Request approval','Submit a business record for approval',array['admin','manager','accountant','employee','storekeeper']::app_role[],false),
 ('approval.decide','Decide approval','Approve or reject an assigned approval step',array['admin','manager','accountant','employee','storekeeper']::app_role[],false),
 ('approval.read','Read approvals','Read approval queues and decisions',array['admin','manager','accountant']::app_role[],false),
 ('audit.read','Read audit log','Read workspace audit evidence',array['admin','manager','accountant']::app_role[],false),
 ('export.request','Export data','Request or generate data exports',array['admin','manager','accountant']::app_role[],false),
 ('fx.convert','Convert currency','Create controlled currency conversions',array['admin','manager','accountant']::app_role[],false),
 ('branch.read','Read branches','Read assigned branch information',array['admin','manager','employee','storekeeper']::app_role[],false),
 ('invoice.read','Read invoices','Read invoices in assigned scope',array['admin','manager','accountant','employee']::app_role[],false),
 ('invoice.create','Create invoices','Create invoice drafts',array['admin','manager','accountant']::app_role[],false),
 ('invoice.edit','Edit invoices','Edit permitted invoice drafts',array['admin','manager','accountant']::app_role[],false),
 ('invoice.issue','Issue invoices','Issue or finalize invoices',array['admin','manager','accountant']::app_role[],true),
 ('invoice.refund','Refund invoices','Create controlled refunds',array['admin','manager','accountant']::app_role[],true),
 ('invoice.delete_deactivate','Deactivate invoices','Void or deactivate eligible records',array['admin','manager']::app_role[],true),
 ('ledger.post','Post ledger','Post financial journal entries',array['admin','manager','accountant']::app_role[],true),
 ('bank.pay','Pay bank transaction','Initiate or confirm a payment action',array['admin','manager','accountant']::app_role[],true),
 ('document.export','Export documents','Export private workspace documents',array['admin','manager','accountant']::app_role[],false),
 ('document.delete','Delete documents','Delete documents outside retention/legal hold',array['admin','manager']::app_role[],true),
 ('team.manage','Manage team','Invite, change and deactivate team members',array['admin','manager']::app_role[],true),
 ('integration.configure','Configure integrations','Configure providers, scopes and webhook endpoints',array['admin','manager']::app_role[],true),
 ('workspace.configure','Configure workspace','Change workspace business configuration',array['admin','manager']::app_role[],true),
 ('workspace.administer','Administer workspace','Manage owners, security and privileged settings',array['admin']::app_role[],true),
 ('tax.activate','Activate tax rules','Approve tax rule activation',array['admin']::app_role[],true),
 ('period.reopen','Reopen accounting period','Reopen a closed accounting period',array['admin']::app_role[],true)
on conflict(permission_key) do update set label=excluded.label,description=excluded.description,default_roles=excluded.default_roles,elevated=excluded.elevated;

alter table public.workspace_permission_overrides drop constraint if exists workspace_permission_overrides_permission_key_check;
alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check
  check(permission_key in (select permission_key from public.workspace_permission_catalog));
alter table public.workspace_permission_delegations drop constraint if exists workspace_permission_delegations_permission_keys_check;
alter table public.workspace_permission_delegations add constraint workspace_permission_delegations_permission_keys_check
  check(permission_keys <@ (select array_agg(permission_key) from public.workspace_permission_catalog));

create or replace function public.main_workspace_has_permission(p_workspace_id text,p_member_id uuid,p_permission_key text)
returns boolean
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare v_role app_role; v_effect text; v_defaults app_role[];
begin
  if p_workspace_id is null or p_member_id is null or p_permission_key is null then return false; end if;
  select m.role into v_role from public.workspace_members m
   where m.id=p_member_id and m.workspace_id=p_workspace_id and m.status='active';
  if v_role is null then return false; end if;
  select o.effect into v_effect from public.workspace_permission_overrides o
   where o.workspace_id=p_workspace_id and o.member_id=p_member_id and o.permission_key=p_permission_key;
  if found then return v_effect='allow'; end if;
  select o.effect into v_effect from public.workspace_permission_overrides o
   where o.workspace_id=p_workspace_id and o.role=v_role and o.permission_key=p_permission_key;
  if found then return v_effect='allow'; end if;
  if exists(
    select 1 from public.workspace_permission_delegations d
    join public.workspace_members delegator on delegator.id=d.delegator_member_id and delegator.workspace_id=d.workspace_id
    where d.workspace_id=p_workspace_id and d.delegate_member_id=p_member_id
      and d.revoked_at is null and d.starts_at<=now() and d.expires_at>now()
      and delegator.status='active' and delegator.role in ('admin'::app_role,'manager'::app_role)
      and p_permission_key=any(d.permission_keys)
  ) then return true; end if;
  select c.default_roles into v_defaults from public.workspace_permission_catalog c where c.permission_key=p_permission_key;
  return coalesce(v_role=any(v_defaults),false);
end;
$function$;
revoke all on function public.main_workspace_has_permission(text,uuid,text) from public,anon,authenticated;
grant execute on function public.main_workspace_has_permission(text,uuid,text) to service_role;

create or replace function public.main_workspace_user_has_permission(p_workspace_id text,p_user_id uuid,p_permission_key text)
returns boolean
language sql
security definer
set search_path=pg_catalog,public
as $function$
  select coalesce((
    select public.main_workspace_has_permission(p_workspace_id,m.id,p_permission_key)
    from public.workspace_members m
    where m.workspace_id=p_workspace_id and m.user_id=p_user_id and m.status='active'
    limit 1
  ),false);
$function$;
revoke all on function public.main_workspace_user_has_permission(text,uuid,text) from public,anon,authenticated;
grant execute on function public.main_workspace_user_has_permission(text,uuid,text) to service_role;

-- 2) Policy conditions and sequential/parallel approval groups.
alter table public.workspace_approval_policies
  add column if not exists approval_groups jsonb not null default '[]'::jsonb,
  add column if not exists conditions jsonb not null default '{}'::jsonb,
  add column if not exists expires_after_hours integer not null default 168,
  add column if not exists policy_version integer not null default 1;
alter table public.workspace_approval_policies
  add constraint workspace_approval_policies_groups_object_check check(jsonb_typeof(approval_groups)='array'),
  add constraint workspace_approval_policies_conditions_object_check check(jsonb_typeof(conditions)='object'),
  add constraint workspace_approval_policies_expiry_check check(expires_after_hours between 1 and 2160);

alter table public.workspace_approval_requests
  drop constraint if exists workspace_approval_requests_status_check;
alter table public.workspace_approval_requests
  add constraint workspace_approval_requests_status_check check(status in ('pending','approved','rejected','cancelled','stale','expired'));
alter table public.workspace_approval_requests
  add column if not exists approval_groups jsonb not null default '[]'::jsonb,
  add column if not exists approval_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists approval_snapshot_hash text,
  add column if not exists context_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists expires_at timestamptz,
  add column if not exists stale_at timestamptz,
  add column if not exists policy_version integer not null default 1;
update public.workspace_approval_requests set expires_at=created_at+interval '7 days' where expires_at is null;
alter table public.workspace_approval_requests alter column expires_at set default (now()+interval '7 days');
alter table public.workspace_approval_requests alter column expires_at set not null;
alter table public.workspace_approval_requests
  add constraint workspace_approval_requests_snapshot_hash_check
  check(approval_snapshot_hash is null or approval_snapshot_hash ~ '^[a-f0-9]{64}$'),
  add constraint workspace_approval_requests_groups_check check(jsonb_typeof(approval_groups)='array'),
  add constraint workspace_approval_requests_context_check check(jsonb_typeof(context_snapshot)='object');

create table if not exists public.workspace_approval_group_steps (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  request_id uuid not null references public.workspace_approval_requests(id) on delete cascade,
  group_no integer not null check(group_no between 1 and 5),
  approval_mode text not null check(approval_mode in ('all','any')),
  approver_role app_role not null,
  status text not null default 'pending' check(status in ('pending','approved','rejected','skipped')),
  decided_by uuid references auth.users(id) on delete set null,
  decision_note text,
  due_at timestamptz not null,
  escalated_from_role app_role,
  escalated_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique(workspace_id,request_id,group_no,approver_role)
);
create index if not exists workspace_approval_group_queue_idx
 on public.workspace_approval_group_steps(workspace_id,status,due_at);
create index if not exists workspace_approval_group_request_idx
 on public.workspace_approval_group_steps(request_id,group_no,status);
alter table public.workspace_approval_group_steps enable row level security;
revoke all on public.workspace_approval_group_steps from public,anon,authenticated;
grant all on public.workspace_approval_group_steps to service_role;
drop policy if exists workspace_approval_group_steps_deny_client_access on public.workspace_approval_group_steps;
create policy workspace_approval_group_steps_deny_client_access on public.workspace_approval_group_steps
 for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_set_approval_policy_v2(
 p_workspace_id text,p_actor_id uuid,p_action_type text,p_enabled boolean,p_minimum_amount numeric,p_currency_code text,
 p_groups jsonb,p_conditions jsonb default '{}'::jsonb,p_expires_after_hours integer default 168,
 p_escalation_after_hours integer default 24,p_escalation_role app_role default 'admin'
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_id uuid; v_roles app_role[]; v_group jsonb; v_role jsonb; v_level integer:=0;
begin
 if p_actor_id is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active' and role in ('admin','manager')) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_action_type not in ('expense.create','expense.update','invoice.issue','invoice.payment.record','journal.post','bank.credit.allocate','bank.debit.allocate')
  or p_enabled is null or p_minimum_amount is null or p_minimum_amount<0 or p_currency_code !~ '^[A-Z]{3}$'
  or jsonb_typeof(p_groups)<>'array' or jsonb_array_length(p_groups) not between 1 and 5
  or jsonb_typeof(coalesce(p_conditions,'{}'::jsonb))<>'object'
  or p_expires_after_hours not between 1 and 2160 or p_escalation_after_hours not between 1 and 720
  or p_escalation_role not in ('admin','manager','accountant') then
  return jsonb_build_object('ok',false,'reason','invalid_policy');
 end if;
 foreach v_group in array (select array_agg(value) from jsonb_array_elements(p_groups)) loop
  v_level:=v_level+1;
  if v_group->>'mode' not in ('all','any') or jsonb_typeof(v_group->'roles')<>'array'
    or jsonb_array_length(v_group->'roles') not between 1 and 5 then
    return jsonb_build_object('ok',false,'reason','invalid_approval_group');
  end if;
  for v_role in select value from jsonb_array_elements(v_group->'roles') loop
   if v_role#>>'{}' not in ('admin','manager','accountant','employee','storekeeper') then
    return jsonb_build_object('ok',false,'reason','invalid_approver_role');
   end if;
  end loop;
  if (select count(*) from jsonb_array_elements_text(v_group->'roles')) <>
     (select count(distinct value) from jsonb_array_elements_text(v_group->'roles')) then
    return jsonb_build_object('ok',false,'reason','duplicate_approver_role');
  end if;
 end loop;
 select array_agg((value->'roles'->>0)::app_role order by ordinality)
 into v_roles from jsonb_array_elements(p_groups) with ordinality;
 insert into public.workspace_approval_policies(
  workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,approval_groups,conditions,
  expires_after_hours,policy_version,escalation_after_hours,escalation_role,created_by,updated_by
 ) values (
  p_workspace_id,p_action_type,p_enabled,p_minimum_amount,upper(p_currency_code),v_roles,p_groups,coalesce(p_conditions,'{}'::jsonb),
  p_expires_after_hours,1,p_escalation_after_hours,p_escalation_role,p_actor_id,p_actor_id
 )
 on conflict(workspace_id,action_type) do update set
  enabled=excluded.enabled,minimum_amount=excluded.minimum_amount,currency_code=excluded.currency_code,
  approval_levels=excluded.approval_levels,approval_groups=excluded.approval_groups,conditions=excluded.conditions,
  expires_after_hours=excluded.expires_after_hours,policy_version=public.workspace_approval_policies.policy_version+1,
  escalation_after_hours=excluded.escalation_after_hours,escalation_role=excluded.escalation_role,
  updated_by=p_actor_id,updated_at=now()
 returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'approval.policy.updated','approval_policy',v_id::text,
  jsonb_build_object('action_type',p_action_type,'group_count',jsonb_array_length(p_groups),'conditions',p_conditions,'policy_version',(select policy_version from public.workspace_approval_policies where id=v_id)));
 return jsonb_build_object('ok',true,'policy_id',v_id);
end;
$function$;
revoke all on function public.main_workspace_set_approval_policy_v2(text,uuid,text,boolean,numeric,text,jsonb,jsonb,integer,integer,app_role) from public,anon,authenticated;
grant execute on function public.main_workspace_set_approval_policy_v2(text,uuid,text,boolean,numeric,text,jsonb,jsonb,integer,integer,app_role) to service_role;

create or replace function public.main_workspace_request_approval_v2(
 p_workspace_id text,p_actor_id uuid,p_action_type text,p_entity_type text,p_entity_id text,
 p_amount numeric,p_currency_code text,p_snapshot jsonb,p_context jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_policy public.workspace_approval_policies%rowtype; v_request public.workspace_approval_requests%rowtype;
 v_groups jsonb; v_group jsonb; v_role jsonb; v_level integer:=0; v_hash text; v_due timestamptz;
 v_context jsonb:=coalesce(p_context,'{}'::jsonb); v_snapshot jsonb:=coalesce(p_snapshot,'{}'::jsonb);
begin
 if p_actor_id is null or not public.main_workspace_user_has_permission(p_workspace_id,p_actor_id,'approval.request') then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_action_type is null or p_entity_type is null or length(btrim(p_entity_type)) not between 1 and 80
  or p_amount is null or p_amount<0 or p_currency_code !~ '^[A-Za-z]{3}$'
  or jsonb_typeof(v_snapshot)<>'object' or jsonb_typeof(v_context)<>'object' then
  return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select * into v_policy from public.workspace_approval_policies
 where workspace_id=p_workspace_id and action_type=p_action_type and enabled
  and currency_code=upper(p_currency_code) and p_amount>=minimum_amount;
 if not found then return jsonb_build_object('ok',false,'reason','approval_policy_not_found'); end if;
 if coalesce(v_policy.conditions,'{}'::jsonb)<>'{}'::jsonb then
  if v_policy.conditions ? 'entity_types' and not (v_policy.conditions->'entity_types' ? p_entity_type) then return jsonb_build_object('ok',false,'reason','approval_context_not_matched'); end if;
  if v_policy.conditions ? 'document_types' and not (v_policy.conditions->'document_types' ? coalesce(v_context->>'document_type','')) then return jsonb_build_object('ok',false,'reason','approval_context_not_matched'); end if;
  if v_policy.conditions ? 'branch_ids' and not (v_policy.conditions->'branch_ids' ? coalesce(v_context->>'branch_id','')) then return jsonb_build_object('ok',false,'reason','approval_context_not_matched'); end if;
  if v_policy.conditions ? 'cost_centres' and not (v_policy.conditions->'cost_centres' ? coalesce(v_context->>'cost_centre','')) then return jsonb_build_object('ok',false,'reason','approval_context_not_matched'); end if;
  if v_policy.conditions ? 'risk_levels' and not (v_policy.conditions->'risk_levels' ? coalesce(v_context->>'risk_level','')) then return jsonb_build_object('ok',false,'reason','approval_context_not_matched'); end if;
 end if;
 v_groups:=v_policy.approval_groups;
 if jsonb_array_length(v_groups)=0 then
  select jsonb_agg(jsonb_build_object('mode','any','roles',jsonb_build_array(role::text)) order by ordinality)
   into v_groups from unnest(v_policy.approval_levels) with ordinality as x(role,ordinality);
 end if;
 v_hash:=encode(digest(jsonb_build_object('workspace_id',p_workspace_id,'action_type',p_action_type,'entity_type',p_entity_type,
   'entity_id',p_entity_id,'amount',p_amount,'currency_code',upper(p_currency_code),'snapshot',v_snapshot,'context',v_context)::text,'sha256'),'hex');
 insert into public.workspace_approval_requests(
  workspace_id,action_type,entity_type,entity_id,amount,currency_code,requested_by,approval_levels,
  escalation_after_hours,escalation_role,prevent_self_approval,payload,approval_groups,approval_snapshot,
  approval_snapshot_hash,context_snapshot,expires_at,policy_version
 ) values (
  p_workspace_id,p_action_type,p_entity_type,p_entity_id,p_amount,upper(p_currency_code),p_actor_id,
  v_policy.approval_levels,v_policy.escalation_after_hours,v_policy.escalation_role,true,v_snapshot,
  v_groups,v_snapshot,v_hash,v_context,now()+make_interval(hours=>v_policy.expires_after_hours),v_policy.policy_version
 ) returning * into v_request;
 v_due:=now()+make_interval(hours=>v_policy.escalation_after_hours);
 for v_group in select value from jsonb_array_elements(v_groups) loop
  v_level:=v_level+1;
  for v_role in select value from jsonb_array_elements(v_group->'roles') loop
   insert into public.workspace_approval_group_steps(workspace_id,request_id,group_no,approval_mode,approver_role,due_at)
   values(p_workspace_id,v_request.id,v_level,v_group->>'mode',(v_role#>>'{}')::app_role,v_due);
  end loop;
 end loop;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'approval.requested','approval_request',v_request.id::text,
  jsonb_build_object('action_type',p_action_type,'amount',p_amount,'currency_code',upper(p_currency_code),'snapshot_hash',v_hash,'expires_at',v_request.expires_at,'groups',v_groups));
 return jsonb_build_object('ok',true,'request_id',v_request.id,'status',v_request.status,'snapshot_hash',v_hash,'expires_at',v_request.expires_at);
end;
$function$;
revoke all on function public.main_workspace_request_approval_v2(text,uuid,text,text,text,numeric,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_request_approval_v2(text,uuid,text,text,text,numeric,text,jsonb,jsonb) to service_role;

create or replace function public.main_workspace_decide_approval_v2(
 p_workspace_id text,p_actor_id uuid,p_request_id uuid,p_decision text,p_note text default null
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_request public.workspace_approval_requests%rowtype; v_member public.workspace_members%rowtype;
 v_step public.workspace_approval_group_steps%rowtype; v_group_mode text; v_remaining integer; v_approved integer; v_group_count integer;
 v_delegated boolean:=false; v_effective_role app_role; v_next integer; v_note text:=left(coalesce(p_note,''),1000);
begin
 select * into v_member from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active';
 if not found or not public.main_workspace_has_permission(p_workspace_id,v_member.id,'approval.decide') then
  return jsonb_build_object('ok',false,'reason','approver_permission_required');
 end if;
 select * into v_request from public.workspace_approval_requests where workspace_id=p_workspace_id and id=p_request_id for update;
 if not found or v_request.status<>'pending' then return jsonb_build_object('ok',false,'reason','request_not_pending'); end if;
 if v_request.expires_at<=now() then
  update public.workspace_approval_requests set status='expired',decided_at=now(),updated_at=now() where id=p_request_id;
  update public.workspace_approval_group_steps set status='skipped' where request_id=p_request_id and status='pending';
  return jsonb_build_object('ok',false,'reason','approval_expired');
 end if;
 if p_decision not in ('approve','reject') then return jsonb_build_object('ok',false,'reason','invalid_decision'); end if;
 if v_request.requested_by=p_actor_id and v_request.prevent_self_approval then return jsonb_build_object('ok',false,'reason','self_approval_blocked'); end if;
 v_effective_role:=v_member.role;
 select * into v_step from public.workspace_approval_group_steps
  where workspace_id=p_workspace_id and request_id=p_request_id and group_no=v_request.current_level
   and approver_role=v_effective_role and status='pending' for update;
 if not found then
  select delegator.role into v_effective_role from public.workspace_permission_delegations d
   join public.workspace_members delegator on delegator.id=d.delegator_member_id and delegator.workspace_id=d.workspace_id
   join public.workspace_approval_group_steps s on s.workspace_id=d.workspace_id and s.request_id=p_request_id
    and s.group_no=v_request.current_level and s.approver_role=delegator.role and s.status='pending'
   where d.workspace_id=p_workspace_id and d.delegate_member_id=v_member.id and d.revoked_at is null
    and d.starts_at<=now() and d.expires_at>now() and 'approval.decide'=any(d.permission_keys)
    and delegator.status='active' and delegator.role in ('admin','manager')
   limit 1;
  if v_effective_role is null then return jsonb_build_object('ok',false,'reason','approver_role_required'); end if;
  select * into v_step from public.workspace_approval_group_steps
   where workspace_id=p_workspace_id and request_id=p_request_id and group_no=v_request.current_level
    and approver_role=v_effective_role and status='pending' for update;
  v_delegated:=true;
 end if;
 update public.workspace_approval_group_steps set status=case when p_decision='approve' then 'approved' else 'rejected' end,
  decided_by=p_actor_id,decision_note=nullif(btrim(v_note),''),decided_at=now() where id=v_step.id;
 v_group_mode:=v_step.approval_mode;
 if p_decision='reject' then
  select count(*) into v_remaining from public.workspace_approval_group_steps
   where request_id=p_request_id and group_no=v_request.current_level and status='pending';
  if v_group_mode='all' or v_remaining=0 then
   update public.workspace_approval_requests set status='rejected',decided_at=now(),updated_at=now() where id=p_request_id;
   update public.workspace_approval_group_steps set status='skipped' where request_id=p_request_id and status='pending';
  end if;
 else
  if v_group_mode='any' then
   update public.workspace_approval_group_steps set status='skipped' where request_id=p_request_id and group_no=v_request.current_level and status='pending';
  end if;
  select count(*) into v_remaining from public.workspace_approval_group_steps
   where request_id=p_request_id and group_no=v_request.current_level and status='pending';
  select count(*) into v_approved from public.workspace_approval_group_steps
   where request_id=p_request_id and group_no=v_request.current_level and status='approved';
  select count(*) into v_group_count from public.workspace_approval_group_steps
   where request_id=p_request_id and group_no=v_request.current_level;
  if v_remaining=0 and ((v_group_mode='any' and v_approved>=1) or (v_group_mode='all' and v_approved=v_group_count)) then
   v_next:=v_request.current_level+1;
   if not exists(select 1 from public.workspace_approval_group_steps where request_id=p_request_id and group_no=v_next) then
    update public.workspace_approval_requests set status='approved',decided_at=now(),updated_at=now() where id=p_request_id;
   else
    update public.workspace_approval_requests set current_level=v_next,updated_at=now() where id=p_request_id;
   end if;
  end if;
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'approval.'||p_decision,'approval_request',p_request_id::text,
  jsonb_build_object('group_no',v_step.group_no,'approver_role',v_effective_role,'delegated',v_delegated,'note',v_note));
 select status into v_request.status from public.workspace_approval_requests where id=p_request_id;
 return jsonb_build_object('ok',true,'status',v_request.status);
end;
$function$;
revoke all on function public.main_workspace_decide_approval_v2(text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_decide_approval_v2(text,uuid,uuid,text,text) to service_role;

-- Snapshot edits automatically stale an outstanding request; no silent carry-over of approval.
create or replace function public.main_workspace_mark_approval_snapshot_stale()
returns trigger language plpgsql set search_path=pg_catalog,public as $function$
begin
 if old.status='pending' and (
   new.amount is distinct from old.amount or new.currency_code is distinct from old.currency_code
   or new.entity_type is distinct from old.entity_type or new.entity_id is distinct from old.entity_id
   or new.payload is distinct from old.payload or new.approval_snapshot is distinct from old.approval_snapshot
   or new.context_snapshot is distinct from old.context_snapshot or new.approval_snapshot_hash is distinct from old.approval_snapshot_hash
 ) then
  new.status:='stale'; new.stale_at:=now(); new.decided_at:=now(); new.updated_at:=now();
 end if;
 return new;
end;
$function$;
drop trigger if exists workspace_approval_snapshot_stale on public.workspace_approval_requests;
create trigger workspace_approval_snapshot_stale before update on public.workspace_approval_requests
for each row execute function public.main_workspace_mark_approval_snapshot_stale();

create or replace function public.main_workspace_finish_stale_approval()
returns trigger language plpgsql set search_path=pg_catalog,public as $function$
begin
 if new.status='stale' and old.status='pending' then
  update public.workspace_approval_group_steps set status='skipped' where request_id=new.id and status='pending';
  update public.workspace_approval_steps set status='skipped' where request_id=new.id and status='pending';
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(new.workspace_id,null,'approval.snapshot_invalidated','approval_request',new.id::text,jsonb_build_object('snapshot_hash_before',old.approval_snapshot_hash));
 end if;
 return new;
end;
$function$;
drop trigger if exists workspace_approval_snapshot_stale_audit on public.workspace_approval_requests;
create trigger workspace_approval_snapshot_stale_audit after update on public.workspace_approval_requests
for each row execute function public.main_workspace_finish_stale_approval();

create or replace function public.expire_main_workspace_approval_requests(p_limit integer default 500)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_count integer;
begin
 if p_limit not between 1 and 2000 then raise exception 'invalid expiry batch size'; end if;
 with expired as (
  select id,workspace_id from public.workspace_approval_requests
  where status='pending' and expires_at<=now()
  order by expires_at,id limit p_limit for update skip locked
 ), changed as (
  update public.workspace_approval_requests r set status='expired',decided_at=now(),updated_at=now()
  from expired e where r.id=e.id returning r.id,r.workspace_id
 ), steps as (
  update public.workspace_approval_group_steps s set status='skipped'
  from changed c where s.request_id=c.id and s.status='pending' returning s.id
 ), audited as (
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  select workspace_id,null,'approval.expired','approval_request',id::text,jsonb_build_object('automatic_approval',false) from changed returning id
 ) select count(*) into v_count from audited;
 return coalesce(v_count,0);
end;
$function$;
revoke all on function public.expire_main_workspace_approval_requests(integer) from public,anon,authenticated;
grant execute on function public.expire_main_workspace_approval_requests(integer) to service_role;
select cron.schedule('plivex-main-workspace-approval-expiry','*/5 * * * *','select public.expire_main_workspace_approval_requests(500);');

-- 3) Document scope, version history and scan state. A version group is scoped to one workspace.
alter table public.workspace_documents
 add column if not exists scope_type text not null default 'workspace',
 add column if not exists scope_id text,
 add column if not exists version_group_id uuid,
 add column if not exists version_number integer not null default 1,
 add column if not exists previous_version_id uuid,
 add column if not exists malware_scan_status text not null default 'not_available',
 add column if not exists malware_scan_provider text,
 add column if not exists malware_scanned_at timestamptz;
update public.workspace_documents set version_group_id=id where version_group_id is null;
alter table public.workspace_documents alter column version_group_id set not null;
alter table public.workspace_documents
 add constraint workspace_documents_scope_type_check check(scope_type in ('workspace','entity','customer','supplier','branch')),
 add constraint workspace_documents_scope_id_check check((scope_type='workspace' and scope_id is null) or (scope_type<>'workspace' and scope_id is not null and length(btrim(scope_id)) between 1 and 160)),
 add constraint workspace_documents_version_number_check check(version_number between 1 and 10000),
 add constraint workspace_documents_malware_scan_status_check check(malware_scan_status in ('not_available','pending','clean','infected','error')),
 add constraint workspace_documents_previous_version_fk foreign key(previous_version_id) references public.workspace_documents(id) on delete restrict;
create unique index if not exists workspace_documents_version_uidx on public.workspace_documents(workspace_id,version_group_id,version_number);
create index if not exists workspace_documents_scope_idx on public.workspace_documents(workspace_id,scope_type,scope_id,created_at desc);

create or replace function public.prevent_main_workspace_document_version_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $function$
begin
 if old.workspace_id is distinct from new.workspace_id or old.version_group_id is distinct from new.version_group_id
  or old.version_number is distinct from new.version_number or old.previous_version_id is distinct from new.previous_version_id
  or old.storage_path is distinct from new.storage_path or old.sha256 is distinct from new.sha256 then
  raise exception 'DOCUMENT_VERSION_IMMUTABLE' using errcode='42501';
 end if;
 return new;
end;
$function$;
drop trigger if exists workspace_documents_version_immutable on public.workspace_documents;
create trigger workspace_documents_version_immutable before update on public.workspace_documents
for each row execute function public.prevent_main_workspace_document_version_mutation();

-- 4) Provider-neutral commercial entitlements. Existing Paddle/Cashfree prices and subscriptions are not rewritten.
create table if not exists public.workspace_entitlement_definitions (
 feature_key text primary key,
 description text not null,
 unit_name text,
 metered boolean not null default false,
 created_at timestamptz not null default now()
);
create table if not exists public.workspace_provider_price_objects (
 id uuid primary key default gen_random_uuid(),
 provider text not null check(provider in ('paddle','cashfree','payu','phonepe')),
 internal_plan_key text not null,
 country_code text not null check(country_code in ('IN','US','GB','AE','CA','AU','SG')),
 currency_code text not null check(currency_code in ('INR','USD','GBP','AED','CAD','AUD','SGD')),
 provider_price_id text not null,
 effective_from timestamptz not null,
 effective_until timestamptz,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 unique(provider,country_code,currency_code,internal_plan_key,provider_price_id),
 check(effective_until is null or effective_until>effective_from)
);
create table if not exists public.workspace_entitlement_overrides (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 feature_key text not null references public.workspace_entitlement_definitions(feature_key),
 enabled boolean not null,
 starts_at timestamptz not null default now(),
 expires_at timestamptz,
 reason text not null check(length(btrim(reason)) between 3 and 500),
 approved_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 check(expires_at is null or expires_at>starts_at)
);
create index if not exists workspace_entitlement_override_lookup_idx on public.workspace_entitlement_overrides(workspace_id,feature_key,starts_at,expires_at);
create table if not exists public.workspace_usage_counters (
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 feature_key text not null references public.workspace_entitlement_definitions(feature_key),
 period_start timestamptz not null,
 period_end timestamptz not null,
 used_units bigint not null default 0 check(used_units>=0),
 updated_at timestamptz not null default now(),
 primary key(workspace_id,feature_key,period_start),
 check(period_end>period_start)
);
create table if not exists public.workspace_grandfathered_contracts (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 internal_plan_key text not null,
 contract_version text not null,
 starts_at timestamptz not null,
 ends_at timestamptz,
 preserved_price_minor bigint,
 currency_code text not null check(currency_code in ('INR','USD','GBP','AED','CAD','AUD','SGD')),
 approved_by uuid not null references auth.users(id) on delete restrict,
 reason text not null check(length(btrim(reason)) between 3 and 500),
 created_at timestamptz not null default now(),
 check(ends_at is null or ends_at>starts_at)
);
do $$ declare t text; begin
 foreach t in array array['workspace_entitlement_definitions','workspace_provider_price_objects','workspace_entitlement_overrides','workspace_usage_counters','workspace_grandfathered_contracts'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
  execute format('drop policy if exists %I on public.%I',t||'_deny_client_access',t);
  execute format('create policy %I on public.%I for all to anon,authenticated using(false) with check(false)',t||'_deny_client_access',t);
 end loop;
end $$;

insert into public.workspace_entitlement_definitions(feature_key,description,unit_name,metered) values
 ('invoice.issue','Issue an invoice','invoice',false),
 ('team.seats','Active workspace team seats','seat',true),
 ('api.requests','Public API requests','request',true),
 ('document.storage_bytes','Private document storage','byte',true),
 ('automation.runs','Automation executions','run',true)
on conflict(feature_key) do nothing;

create or replace function public.main_workspace_has_entitlement(p_workspace_id text,p_feature_key text)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_override boolean; v_allowed boolean:=false;
begin
 select o.enabled into v_override from public.workspace_entitlement_overrides o
 where o.workspace_id=p_workspace_id and o.feature_key=p_feature_key
  and o.starts_at<=now() and (o.expires_at is null or o.expires_at>now())
 order by o.created_at desc limit 1;
 if found then return v_override; end if;
 select exists(
  select 1 from public.subscriptions s join public.plan_features f on f.plan=s.tier::text
  where s.workspace_id=p_workspace_id and s.status::text in ('active','trial')
   and (s.started_at is null or s.started_at<=now())
   and (s.expires_at is null or s.expires_at>now())
   and f.feature=p_feature_key and f.allowed=true
 ) into v_allowed;
 if v_allowed then return true; end if;
 return exists(select 1 from public.workspace_grandfathered_contracts g
  where g.workspace_id=p_workspace_id and g.starts_at<=now() and (g.ends_at is null or g.ends_at>now())
   and exists(select 1 from public.plan_features f where f.plan=g.internal_plan_key and f.feature=p_feature_key and f.allowed));
end;
$function$;
revoke all on function public.main_workspace_has_entitlement(text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_has_entitlement(text,text) to service_role;

create or replace function public.main_workspace_consume_usage(
 p_workspace_id text,p_feature_key text,p_units bigint,p_period_start timestamptz,p_period_end timestamptz,p_max_units bigint
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_used bigint;
begin
 if p_workspace_id is null or p_feature_key is null or p_units is null or p_units<=0 or p_period_start is null or p_period_end<=p_period_start or p_max_units is null or p_max_units<0 then
  return jsonb_build_object('ok',false,'reason','invalid_usage_request');
 end if;
 insert into public.workspace_usage_counters(workspace_id,feature_key,period_start,period_end,used_units)
 values(p_workspace_id,p_feature_key,p_period_start,p_period_end,0)
 on conflict(workspace_id,feature_key,period_start) do nothing;
 update public.workspace_usage_counters set used_units=used_units+p_units,updated_at=now()
 where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start
  and period_end=p_period_end and used_units+p_units<=p_max_units
 returning used_units into v_used;
 if not found then
  select used_units into v_used from public.workspace_usage_counters
  where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start;
  return jsonb_build_object('ok',false,'reason','usage_limit_exceeded','used_units',coalesce(v_used,0),'limit',p_max_units);
 end if;
 return jsonb_build_object('ok',true,'used_units',v_used,'limit',p_max_units);
end;
$function$;
revoke all on function public.main_workspace_consume_usage(text,text,bigint,timestamptz,timestamptz,bigint) from public,anon,authenticated;
grant execute on function public.main_workspace_consume_usage(text,text,bigint,timestamptz,timestamptz,bigint) to service_role;

commit;
