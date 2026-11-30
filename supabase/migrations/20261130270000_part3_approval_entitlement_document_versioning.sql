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
 ('period.reopen','Reopen accounting period','Reopen a closed accounting period',array['admin']::app_role[],true),
 ('document.read','Read private documents','View and download workspace-scoped documents',array['admin','manager','accountant']::app_role[],false),
 ('document.upload','Upload private documents','Upload and version private workspace documents',array['admin','manager','accountant']::app_role[],false),
 ('document.retention_manage','Manage document retention','Set legal holds and retention controls',array['admin','manager']::app_role[],true),
 ('document.sign','Create signature requests','Create expiring document signature requests',array['admin','manager','accountant']::app_role[],true),
 ('document.ocr','Run document OCR','Submit documents for OCR extraction',array['admin','manager','accountant','employee']::app_role[],false),
 ('message.send','Send approved messages','Send provider-approved customer messages',array['admin','manager']::app_role[],true),
 ('api.manage','Manage API keys','Create, rotate and revoke scoped API keys',array['admin','manager']::app_role[],true)
on conflict(permission_key) do update set label=excluded.label,description=excluded.description,default_roles=excluded.default_roles,elevated=excluded.elevated;

alter table public.workspace_permission_overrides drop constraint if exists workspace_permission_overrides_permission_key_check;
alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check
  check(permission_key in ('approval.request','approval.decide','approval.read','audit.read','export.request','fx.convert','branch.read','invoice.read','invoice.create','invoice.edit','invoice.issue','invoice.refund','invoice.delete_deactivate','ledger.post','bank.pay','document.export','document.delete','team.manage','integration.configure','workspace.configure','workspace.administer','tax.activate','period.reopen','document.read','document.upload','document.retention_manage','document.sign','document.ocr','message.send','api.manage'));
alter table public.workspace_permission_delegations drop constraint if exists workspace_permission_delegations_permission_keys_check;
alter table public.workspace_permission_delegations drop constraint if exists workspace_permission_delegations_permission_keys_check1;
alter table public.workspace_permission_delegations add constraint workspace_permission_delegations_permission_keys_check
  check(cardinality(permission_keys) between 1 and 32);
alter table public.workspace_permission_delegations add constraint workspace_permission_delegations_permission_keys_check1
  check(permission_keys <@ array['approval.request','approval.decide','approval.read','audit.read','export.request','fx.convert','branch.read','invoice.read','invoice.create','invoice.edit','invoice.issue','invoice.refund','invoice.delete_deactivate','ledger.post','bank.pay','document.export','document.delete','team.manage','integration.configure','workspace.configure','workspace.administer','tax.activate','period.reopen']::text[]);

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


-- Expanded delegation and override RPCs accept only catalogue keys and retain owner/admin checks.
create or replace function public.main_workspace_permission_delegation_create(
 p_workspace_id text,p_delegate_member_id uuid,p_permission_keys text[],p_expires_at timestamptz
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid(); v_delegator uuid; v_delegate public.workspace_members%rowtype; v_row public.workspace_permission_delegations%rowtype;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select id into v_delegator from public.workspace_members where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
 select * into v_delegate from public.workspace_members where workspace_id=p_workspace_id and id=p_delegate_member_id and status='active';
 if v_delegator is null or not found or v_delegate.id is null or v_delegate.user_id=v_user then return jsonb_build_object('ok',false,'reason','member_not_found'); end if;
 if p_permission_keys is null or cardinality(p_permission_keys) not between 1 and 32
  or cardinality(p_permission_keys)<>(select count(distinct x) from unnest(p_permission_keys) x)
  or exists(select 1 from unnest(p_permission_keys) k where not exists(select 1 from public.workspace_permission_catalog c where c.permission_key=k))
  or p_expires_at<=now() or p_expires_at>now()+interval '90 days' then return jsonb_build_object('ok',false,'reason','invalid_delegation'); end if;
 insert into public.workspace_permission_delegations(workspace_id,delegator_member_id,delegate_member_id,permission_keys,expires_at,created_by)
 values(p_workspace_id,v_delegator,p_delegate_member_id,p_permission_keys,p_expires_at,v_user) returning * into v_row;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'permission.delegation.created','permission_delegation',v_row.id::text,
  jsonb_build_object('delegate_member_id',p_delegate_member_id,'permission_keys',p_permission_keys,'expires_at',p_expires_at));
 return jsonb_build_object('ok',true,'delegation_id',v_row.id);
end;
$function$;
revoke all on function public.main_workspace_permission_delegation_create(text,uuid,text[],timestamptz) from public,anon;
grant execute on function public.main_workspace_permission_delegation_create(text,uuid,text[],timestamptz) to authenticated;

create or replace function public.main_workspace_permission_override_set(
 p_workspace_id text,p_member_id uuid,p_role app_role,p_permission_key text,p_effect text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid(); v_member public.workspace_members%rowtype;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if (p_member_id is not null)=(p_role is not null) or p_effect not in ('allow','deny')
  or not exists(select 1 from public.workspace_permission_catalog where permission_key=p_permission_key) then
  return jsonb_build_object('ok',false,'reason','invalid_override');
 end if;
 if p_member_id is not null then
  select * into v_member from public.workspace_members where id=p_member_id and workspace_id=p_workspace_id and status='active';
  if not found then return jsonb_build_object('ok',false,'reason','member_not_found'); end if;
  delete from public.workspace_permission_overrides where workspace_id=p_workspace_id and member_id=p_member_id and permission_key=p_permission_key;
  insert into public.workspace_permission_overrides(workspace_id,member_id,permission_key,effect,set_by)
  values(p_workspace_id,p_member_id,p_permission_key,p_effect,v_user);
 else
  delete from public.workspace_permission_overrides where workspace_id=p_workspace_id and role=p_role and permission_key=p_permission_key;
  insert into public.workspace_permission_overrides(workspace_id,role,permission_key,effect,set_by)
  values(p_workspace_id,p_role,p_permission_key,p_effect,v_user);
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'permission.override.updated','permission_override',coalesce(p_member_id::text,p_role::text),
  jsonb_build_object('permission_key',p_permission_key,'effect',p_effect));
 return jsonb_build_object('ok',true);
end;
$function$;
revoke all on function public.main_workspace_permission_override_set(text,uuid,app_role,text,text) from public,anon;
grant execute on function public.main_workspace_permission_override_set(text,uuid,app_role,text,text) to authenticated;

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
 for v_group in select value from jsonb_array_elements(p_groups) loop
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

alter table public.workspace_approval_group_steps
 add column if not exists escalated_to_role app_role;

create or replace function public.escalate_main_workspace_parallel_approval_steps(p_limit integer default 200)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_count integer;
begin
 if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid escalation batch size'; end if;
 with due as (
  select s.id,s.workspace_id,s.request_id,s.approver_role,r.escalation_role,r.escalation_after_hours
  from public.workspace_approval_group_steps s
  join public.workspace_approval_requests r on r.id=s.request_id and r.workspace_id=s.workspace_id
  where s.status='pending' and s.due_at<=now() and s.escalated_at is null and r.status='pending' and r.expires_at>now()
  order by s.due_at,s.id limit p_limit for update of s skip locked
 ), changed as (
  update public.workspace_approval_group_steps s
   set escalated_from_role=d.approver_role,escalated_to_role=d.escalation_role,
    escalated_at=now(),due_at=now()+make_interval(hours=>d.escalation_after_hours)
  from due d where s.id=d.id
  returning s.workspace_id,s.request_id,s.id,s.approver_role,s.escalated_to_role
 ), audited as (
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  select workspace_id,null,'approval.escalated','approval_request',request_id::text,
   jsonb_build_object('step_id',id,'from_role',approver_role,'to_role',escalated_to_role,'notification_only',true,'approval_bypassed',false)
  from changed returning id
 ) select count(*) into v_count from audited;
 return coalesce(v_count,0);
end;
$function$;
revoke all on function public.escalate_main_workspace_parallel_approval_steps(integer) from public,anon,authenticated;
grant execute on function public.escalate_main_workspace_parallel_approval_steps(integer) to service_role;
select cron.schedule('plivex-main-workspace-approval-escalation','*/5 * * * *','select public.escalate_main_workspace_parallel_approval_steps(200);');

create or replace function public.main_workspace_decide_approval_v2(
 p_workspace_id text,p_actor_id uuid,p_request_id uuid,p_decision text,p_note text default null
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_request public.workspace_approval_requests%rowtype; v_member public.workspace_members%rowtype;
 v_step public.workspace_approval_group_steps%rowtype; v_group_mode text; v_remaining integer; v_approved integer; v_group_count integer;
 v_delegated boolean:=false; v_escalated boolean:=false; v_effective_role app_role; v_next integer; v_note text:=left(coalesce(p_note,''),1000);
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
  select * into v_step from public.workspace_approval_group_steps
   where workspace_id=p_workspace_id and request_id=p_request_id and group_no=v_request.current_level
    and escalated_to_role=v_member.role and status='pending' for update;
  if found then v_effective_role:=v_step.approver_role; v_escalated:=true; end if;
 end if;
 if not found and not v_escalated then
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
  jsonb_build_object('group_no',v_step.group_no,'approver_role',v_effective_role,'delegated',v_delegated,'escalated',v_escalated,'note',v_note));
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
 if p_limit is null or p_limit not between 1 and 2000 then raise exception 'invalid expiry batch size'; end if;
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


-- Expire requests in bounded batches. Expiry never approves or bypasses a step.
create or replace function public.main_workspace_cancel_approval_v2(p_workspace_id text,p_actor_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_request public.workspace_approval_requests%rowtype;
begin
 if p_actor_id is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active') then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select * into v_request from public.workspace_approval_requests where workspace_id=p_workspace_id and id=p_request_id for update;
 if not found or v_request.status<>'pending' then return jsonb_build_object('ok',false,'reason','request_not_cancellable'); end if;
 if v_request.requested_by<>p_actor_id and not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active' and role in ('admin','manager')) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 update public.workspace_approval_requests set status='cancelled',decided_at=now(),updated_at=now() where id=p_request_id;
 update public.workspace_approval_group_steps set status='skipped' where request_id=p_request_id and status='pending';
 update public.workspace_approval_steps set status='skipped' where request_id=p_request_id and status='pending';
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'approval.cancelled','approval_request',p_request_id::text,'{}'::jsonb);
 return jsonb_build_object('ok',true,'status','cancelled');
end;
$function$;
revoke all on function public.main_workspace_cancel_approval_v2(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_cancel_approval_v2(text,uuid,uuid) to service_role;

create or replace function public.main_workspace_list_approval_requests(p_workspace_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid(); v_role app_role; v_member_id uuid; v_rows jsonb;
begin
 select role into v_role from public.workspace_members
  where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
 select id into v_member_id from public.workspace_members
  where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
 if v_user is null or v_role is null or v_member_id is null then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',r.id,'action_type',r.action_type,'entity_type',r.entity_type,'entity_id',r.entity_id,
  'amount',r.amount,'currency_code',r.currency_code,'requested_by',r.requested_by,'status',r.status,
  'current_level',r.current_level,'approval_levels',r.approval_levels,'approval_groups',r.approval_groups,
  'approval_snapshot_hash',r.approval_snapshot_hash,'expires_at',r.expires_at,'stale_at',r.stale_at,
  'created_at',r.created_at,
  'steps',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'level',s.level,'approver_role',s.approver_role,'status',s.status,'due_at',s.due_at,'escalated_at',s.escalated_at,'decision_note',s.decision_note) order by s.level),'[]'::jsonb) from public.workspace_approval_steps s where s.request_id=r.id),
  'parallel_steps',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'group_no',g.group_no,'approval_mode',g.approval_mode,'approver_role',g.approver_role,'status',g.status,'due_at',g.due_at,'escalated_at',g.escalated_at,'escalated_to_role',g.escalated_to_role,'decision_note',g.decision_note) order by g.group_no,g.approver_role),'[]'::jsonb) from public.workspace_approval_group_steps g where g.request_id=r.id)
 ) order by r.created_at desc),'[]'::jsonb)
 into v_rows from public.workspace_approval_requests r
 where r.workspace_id=p_workspace_id and (
  r.requested_by=v_user or v_role in ('admin','manager','accountant')
  or exists(select 1 from public.workspace_approval_steps s where s.request_id=r.id and s.level=r.current_level and s.approver_role=v_role and s.status='pending')
  or exists(select 1 from public.workspace_approval_group_steps g where g.request_id=r.id and g.group_no=r.current_level and g.approver_role=v_role and g.status='pending')
  or exists(select 1 from public.workspace_permission_delegations d join public.workspace_members delegator on delegator.id=d.delegator_member_id and delegator.workspace_id=d.workspace_id
    where d.workspace_id=p_workspace_id and d.delegate_member_id=v_member_id and d.revoked_at is null and d.starts_at<=now() and d.expires_at>now()
     and d.permission_keys && array['approval.read','approval.decide']::text[] and delegator.status='active')
 );
 return jsonb_build_object('ok',true,'requests',v_rows);
end;
$function$;
revoke all on function public.main_workspace_list_approval_requests(text) from public,anon;
grant execute on function public.main_workspace_list_approval_requests(text) to authenticated;

-- Material business-field changes invalidate matching outstanding requests.
create or replace function public.invalidate_main_workspace_approval_on_record_change()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_old jsonb:=to_jsonb(old); v_new jsonb:=case when tg_op='DELETE' then '{}'::jsonb else to_jsonb(new) end;
 v_workspace text:=coalesce(v_new->>'workspace_id',v_old->>'workspace_id');
 v_id text:=coalesce(v_new->>'id',v_old->>'id'); v_entity text; v_before jsonb; v_after jsonb;
begin
 v_entity:=case tg_table_name when 'invoices' then 'invoice' when 'expenses' then 'expense' when 'purchase_orders' then 'purchase_order' when 'journal_entries' then 'journal_entry' when 'journal_entry_lines' then 'journal_entry' when 'bank_statement_transactions' then 'bank_transaction' else null end;
 if tg_table_name='journal_entry_lines' then v_id:=coalesce(v_new->>'entry_id',v_old->>'entry_id'); end if;
 if v_entity is null then if tg_op='DELETE' then return old; else return new; end if; end if;
 if tg_table_name='invoices' then
  v_before:=jsonb_build_object('number',v_old->'number','client_id',v_old->'client_id','client_name',v_old->'client_name','subtotal',v_old->'subtotal','tax_value',v_old->'tax_value','cgst',v_old->'cgst','sgst',v_old->'sgst','igst',v_old->'igst','total',v_old->'total','currency',v_old->'currency','tax_mode',v_old->'tax_mode','issue_date',v_old->'issue_date','due_date',v_old->'due_date','invoice_snapshot',v_old->'invoice_snapshot');
  v_after:=jsonb_build_object('number',v_new->'number','client_id',v_new->'client_id','client_name',v_new->'client_name','subtotal',v_new->'subtotal','tax_value',v_new->'tax_value','cgst',v_new->'cgst','sgst',v_new->'sgst','igst',v_new->'igst','total',v_new->'total','currency',v_new->'currency','tax_mode',v_new->'tax_mode','issue_date',v_new->'issue_date','due_date',v_new->'due_date','invoice_snapshot',v_new->'invoice_snapshot');
 elsif tg_table_name='expenses' then
  v_before:=jsonb_build_object('vendor',v_old->'vendor','category',v_old->'category','amount',v_old->'amount','date',v_old->'date','method',v_old->'method','notes',v_old->'notes','currency_code',v_old->'currency_code','client_id',v_old->'client_id');
  v_after:=jsonb_build_object('vendor',v_new->'vendor','category',v_new->'category','amount',v_new->'amount','date',v_new->'date','method',v_new->'method','notes',v_new->'notes','currency_code',v_new->'currency_code','client_id',v_new->'client_id');
 elsif tg_table_name='journal_entries' then
  v_before:=jsonb_build_object('entry_number',v_old->'entry_number','entry_date',v_old->'entry_date','description',v_old->'description','currency_code',v_old->'currency_code','source_type',v_old->'source_type','source_id',v_old->'source_id');
  v_after:=jsonb_build_object('entry_number',v_new->'entry_number','entry_date',v_new->'entry_date','description',v_new->'description','currency_code',v_new->'currency_code','source_type',v_new->'source_type','source_id',v_new->'source_id');
 elsif tg_table_name='journal_entry_lines' then
  v_before:=jsonb_build_object('account_id',v_old->'account_id','debit',v_old->'debit','credit',v_old->'credit','memo',v_old->'memo');
  v_after:=jsonb_build_object('account_id',v_new->'account_id','debit',v_new->'debit','credit',v_new->'credit','memo',v_new->'memo');
 elsif tg_table_name='bank_statement_transactions' then
  v_before:=jsonb_build_object('transaction_date',v_old->'transaction_date','description',v_old->'description','reference',v_old->'reference','amount',v_old->'amount','direction',v_old->'direction','currency_code',v_old->'currency_code','category',v_old->'category','matched_invoice_id',v_old->'matched_invoice_id','matched_expense_id',v_old->'matched_expense_id');
  v_after:=jsonb_build_object('transaction_date',v_new->'transaction_date','description',v_new->'description','reference',v_new->'reference','amount',v_new->'amount','direction',v_new->'direction','currency_code',v_new->'currency_code','category',v_new->'category','matched_invoice_id',v_new->'matched_invoice_id','matched_expense_id',v_new->'matched_expense_id');
 else
  v_before:=jsonb_build_object('supplier_name',v_old->'supplier_name','supplier_reference',v_old->'supplier_reference','order_date',v_old->'order_date','expected_date',v_old->'expected_date','currency_code',v_old->'currency_code','notes',v_old->'notes');
  v_after:=jsonb_build_object('supplier_name',v_new->'supplier_name','supplier_reference',v_new->'supplier_reference','order_date',v_new->'order_date','expected_date',v_new->'expected_date','currency_code',v_new->'currency_code','notes',v_new->'notes');
 end if;
 if tg_op<>'DELETE' and v_before is not distinct from v_after then return new; end if;
 update public.workspace_approval_requests set status='stale',stale_at=now(),decided_at=now(),updated_at=now()
 where workspace_id=v_workspace and entity_type=v_entity and entity_id=v_id and status='pending';
 if tg_op='DELETE' then return old; else return new; end if;
end;
$function$;
do $block$ begin
 if to_regclass('public.invoices') is not null then
  drop trigger if exists invoices_invalidate_pending_approvals on public.invoices;
  create trigger invoices_invalidate_pending_approvals after update or delete on public.invoices
   for each row execute function public.invalidate_main_workspace_approval_on_record_change();
 end if;
 if to_regclass('public.expenses') is not null then
  drop trigger if exists expenses_invalidate_pending_approvals on public.expenses;
  create trigger expenses_invalidate_pending_approvals after update or delete on public.expenses
   for each row execute function public.invalidate_main_workspace_approval_on_record_change();
 end if;
 if to_regclass('public.purchase_orders') is not null then
  drop trigger if exists purchase_orders_invalidate_pending_approvals on public.purchase_orders;
  create trigger purchase_orders_invalidate_pending_approvals after update or delete on public.purchase_orders
   for each row execute function public.invalidate_main_workspace_approval_on_record_change();
 end if;
 if to_regclass('public.journal_entries') is not null then
  drop trigger if exists journal_entries_invalidate_pending_approvals on public.journal_entries;
  create trigger journal_entries_invalidate_pending_approvals after update or delete on public.journal_entries
   for each row execute function public.invalidate_main_workspace_approval_on_record_change();
 end if;
 if to_regclass('public.journal_entry_lines') is not null then
  drop trigger if exists journal_entry_lines_invalidate_pending_approvals on public.journal_entry_lines;
  create trigger journal_entry_lines_invalidate_pending_approvals after update or delete on public.journal_entry_lines
   for each row execute function public.invalidate_main_workspace_approval_on_record_change();
 end if;
 if to_regclass('public.bank_statement_transactions') is not null then
  drop trigger if exists bank_statement_transactions_invalidate_pending_approvals on public.bank_statement_transactions;
  create trigger bank_statement_transactions_invalidate_pending_approvals after update or delete on public.bank_statement_transactions
   for each row execute function public.invalidate_main_workspace_approval_on_record_change();
 end if;
end $block$;
revoke all on function public.invalidate_main_workspace_approval_on_record_change() from public,anon,authenticated;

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


create or replace function public.validate_main_workspace_document_version()
returns trigger language plpgsql set search_path=pg_catalog,public as $function$
declare v_parent public.workspace_documents%rowtype;
begin
 if new.version_number=1 then
  if new.previous_version_id is not null then raise exception 'DOCUMENT_VERSION_PARENT_INVALID' using errcode='23514'; end if;
  if new.version_group_id is null then new.version_group_id:=new.id; end if;
 else
  if new.previous_version_id is null then raise exception 'DOCUMENT_VERSION_PARENT_REQUIRED' using errcode='23514'; end if;
  select * into v_parent from public.workspace_documents where id=new.previous_version_id;
  if not found or v_parent.workspace_id<>new.workspace_id or v_parent.version_group_id<>new.version_group_id
   or v_parent.version_number<>new.version_number-1 or v_parent.scope_type<>new.scope_type
   or v_parent.scope_id is distinct from new.scope_id then
   raise exception 'DOCUMENT_VERSION_PARENT_INVALID' using errcode='23514';
  end if;
 end if;
 return new;
end;
$function$;
drop trigger if exists workspace_documents_version_validate on public.workspace_documents;
create trigger workspace_documents_version_validate before insert on public.workspace_documents
for each row execute function public.validate_main_workspace_document_version();
revoke all on function public.validate_main_workspace_document_version() from public,anon,authenticated;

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


-- 5) Optional explicit branch/entity scope restrictions for individual Main Workspace members.
alter table public.workspace_members
 add column if not exists scope_mode text not null default 'all';
alter table public.workspace_members
 add constraint workspace_members_scope_mode_check check(scope_mode in ('all','restricted'));

create table if not exists public.workspace_member_scope_grants (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 member_id uuid not null references public.workspace_members(id) on delete cascade,
 scope_type text not null check(scope_type in ('workspace','branch','entity','customer','supplier','cost_centre')),
 scope_id text not null,
 starts_at timestamptz not null default now(),
 expires_at timestamptz,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(workspace_id,member_id,scope_type,scope_id),
 check((scope_type='workspace' and scope_id='*') or (scope_type<>'workspace' and length(btrim(scope_id)) between 1 and 160)),
 check(expires_at is null or expires_at>starts_at)
);
create index if not exists workspace_member_scope_lookup_idx
 on public.workspace_member_scope_grants(workspace_id,member_id,scope_type,scope_id,starts_at,expires_at);
alter table public.workspace_member_scope_grants enable row level security;
revoke all on public.workspace_member_scope_grants from public,anon,authenticated;
grant all on public.workspace_member_scope_grants to service_role;
create policy workspace_member_scope_grants_deny_client_access on public.workspace_member_scope_grants
 for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_user_can_access_scope(
 p_workspace_id text,p_user_id uuid,p_scope_type text,p_scope_id text
) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_member public.workspace_members%rowtype;
begin
 if p_workspace_id is null or p_user_id is null or p_scope_type is null or p_scope_type not in ('workspace','branch','entity','customer','supplier','cost_centre') then return false; end if;
 select * into v_member from public.workspace_members
  where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if not found then return false; end if;
 if v_member.scope_mode='all' then return true; end if;
 return exists(
  select 1 from public.workspace_member_scope_grants g
  where g.workspace_id=p_workspace_id and g.member_id=v_member.id
   and g.starts_at<=now() and (g.expires_at is null or g.expires_at>now())
   and (g.scope_type='workspace' and g.scope_id='*'
     or g.scope_type=p_scope_type and g.scope_id=coalesce(p_scope_id,''))
 );
end;
$function$;
revoke all on function public.main_workspace_user_can_access_scope(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_user_can_access_scope(text,uuid,text,text) to service_role;

create or replace function public.main_workspace_set_member_scope_mode(
 p_workspace_id text,p_actor_id uuid,p_member_id uuid,p_scope_mode text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_target public.workspace_members%rowtype;
begin
 if p_actor_id is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active' and role='admin') then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_scope_mode is null or p_scope_mode not in ('all','restricted') then return jsonb_build_object('ok',false,'reason','invalid_scope_mode'); end if;
 select * into v_target from public.workspace_members where workspace_id=p_workspace_id and id=p_member_id and status='active';
 if not found then return jsonb_build_object('ok',false,'reason','member_not_found'); end if;
 if p_scope_mode='restricted' and not exists(select 1 from public.workspace_member_scope_grants where workspace_id=p_workspace_id and member_id=p_member_id and (expires_at is null or expires_at>now())) then
  return jsonb_build_object('ok',false,'reason','scope_grant_required_before_restricting');
 end if;
 update public.workspace_members set scope_mode=p_scope_mode,updated_at=now() where id=p_member_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'team.scope_mode_changed','workspace_member',p_member_id::text,jsonb_build_object('scope_mode',p_scope_mode));
 return jsonb_build_object('ok',true,'member_id',p_member_id,'scope_mode',p_scope_mode);
end;
$function$;
revoke all on function public.main_workspace_set_member_scope_mode(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.main_workspace_set_member_scope_mode(text,uuid,uuid,text) to service_role;

create or replace function public.main_workspace_set_member_scope_grant(
 p_workspace_id text,p_actor_id uuid,p_member_id uuid,p_scope_type text,p_scope_id text,p_expires_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_grant public.workspace_member_scope_grants%rowtype;
begin
 if p_actor_id is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active' and role='admin') then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_scope_type not in ('workspace','branch','entity','customer','supplier','cost_centre')
  or (p_scope_type='workspace' and p_scope_id<>'*')
  or (p_scope_type<>'workspace' and (p_scope_id is null or length(btrim(p_scope_id)) not between 1 and 160))
  or (p_expires_at is not null and p_expires_at<=now()) then return jsonb_build_object('ok',false,'reason','invalid_scope_grant'); end if;
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and id=p_member_id and status='active') then
  return jsonb_build_object('ok',false,'reason','member_not_found');
 end if;
 insert into public.workspace_member_scope_grants(workspace_id,member_id,scope_type,scope_id,expires_at,created_by)
 values(p_workspace_id,p_member_id,p_scope_type,p_scope_id,p_expires_at,p_actor_id)
 on conflict(workspace_id,member_id,scope_type,scope_id) do update set starts_at=now(),expires_at=excluded.expires_at,created_by=excluded.created_by
 returning * into v_grant;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'team.scope_grant_created','workspace_member',p_member_id::text,
  jsonb_build_object('scope_type',p_scope_type,'scope_id',p_scope_id,'expires_at',p_expires_at));
 return jsonb_build_object('ok',true,'grant_id',v_grant.id);
end;
$function$;
revoke all on function public.main_workspace_set_member_scope_grant(text,uuid,uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.main_workspace_set_member_scope_grant(text,uuid,uuid,text,text,timestamptz) to service_role;

create or replace function public.main_workspace_revoke_member_scope_grant(
 p_workspace_id text,p_actor_id uuid,p_grant_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_member uuid;
begin
 if p_actor_id is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active' and role='admin') then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 delete from public.workspace_member_scope_grants where workspace_id=p_workspace_id and id=p_grant_id returning member_id into v_member;
 if v_member is null then return jsonb_build_object('ok',false,'reason','scope_grant_not_found'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'team.scope_grant_revoked','workspace_member',v_member::text,jsonb_build_object('grant_id',p_grant_id));
 return jsonb_build_object('ok',true);
end;
$function$;
revoke all on function public.main_workspace_revoke_member_scope_grant(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_revoke_member_scope_grant(text,uuid,uuid) to service_role;


-- 6) Subscription event ordering, retryable event receipts, grace and contract-version metadata.
alter table public.subscriptions
 add column if not exists grace_until timestamptz,
 add column if not exists provider_event_created_at timestamptz,
 add column if not exists provider_state_reconciled_at timestamptz,
 add column if not exists internal_plan_key text,
 add column if not exists plan_version integer not null default 1,
 add column if not exists provider_paused boolean not null default false,
 add column if not exists grandfathered_contract_id uuid;
alter table public.subscriptions
 add constraint subscriptions_plan_version_check check(plan_version between 1 and 1000),
 add constraint subscriptions_grace_until_check check(grace_until is null or expires_at is null or grace_until>=expires_at);
alter table public.subscriptions
 add constraint subscriptions_grandfathered_contract_fk
 foreign key(grandfathered_contract_id) references public.workspace_grandfathered_contracts(id) on delete set null;

create table if not exists public.workspace_subscription_provider_events (
 id uuid primary key default gen_random_uuid(),
 provider text not null check(provider in ('paddle','cashfree','payu','phonepe')),
 provider_event_id text not null check(length(btrim(provider_event_id)) between 1 and 200),
 event_type text not null check(length(btrim(event_type)) between 1 and 120),
 provider_created_at timestamptz not null,
 workspace_id text,
 subscription_id uuid references public.subscriptions(id) on delete set null,
 provider_subscription_id text,
 payload_sha256 text not null check(payload_sha256 ~ '^[a-f0-9]{64}$
 payload jsonb not null default '{}'::jsonb,
 processing_status text not null default 'received' check(processing_status in ('received','completed','ignored','failed')),
 outcome_code text,
 processed_at timestamptz,
 created_at timestamptz not null default now(),
 unique(provider,provider_event_id),
 check(jsonb_typeof(payload)='object')
);
create index if not exists workspace_subscription_events_subscription_idx
 on public.workspace_subscription_provider_events(provider,subscription_id,provider_created_at desc);
create index if not exists workspace_subscription_events_status_idx
 on public.workspace_subscription_provider_events(provider,processing_status,created_at);
alter table public.workspace_subscription_provider_events enable row level security;
revoke all on public.workspace_subscription_provider_events from public,anon,authenticated;
grant all on public.workspace_subscription_provider_events to service_role;
create policy workspace_subscription_provider_events_deny_client_access on public.workspace_subscription_provider_events
 for all to anon,authenticated using(false) with check(false);

create or replace function public.apply_paddle_subscription_webhook_event(
 p_event_id text,p_event_type text,p_event_created_at timestamptz,p_subscription_id uuid,
 p_provider_subscription_id text,p_provider_payment_id text,p_currency text,
 p_subtotal_minor bigint,p_total_minor bigint,p_provider_order_status text,p_provider_payment_status text,
 p_payload jsonb,p_payload_sha256 text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $function$
declare v_order public.subscriptions%rowtype; v_event public.workspace_subscription_provider_events%rowtype; v_applied jsonb;
begin
 if p_event_id is null or length(btrim(p_event_id)) not between 1 and 200
  or p_event_type not in ('transaction.completed','transaction.payment_failed','transaction.refunded','transaction.chargeback','subscription.canceled','subscription.past_due','subscription.paused','subscription.resumed')
  or p_event_created_at is null or jsonb_typeof(coalesce(p_payload,'{}'::jsonb))<>'object'
  or p_payload_sha256 is null or p_payload_sha256 !~ '^[a-f0-9]{64}
  return jsonb_build_object('ok',false,'reason','invalid_provider_event');
 end if;
 if p_subscription_id is not null then
  select * into v_order from public.subscriptions where id=p_subscription_id and provider='paddle' and gateway='paddle' for update;
 elsif p_provider_subscription_id is not null then
  select * into v_order from public.subscriptions where provider='paddle' and gateway='paddle'
   and provider_subscription_id=p_provider_subscription_id for update;
 end if;
 if v_order.id is null then return jsonb_build_object('ok',false,'reason','subscription_not_found'); end if;
 if p_provider_subscription_id is not null and v_order.provider_subscription_id is not null
  and v_order.provider_subscription_id<>p_provider_subscription_id then
  return jsonb_build_object('ok',false,'reason','provider_subscription_mismatch');
 end if;

 insert into public.workspace_subscription_provider_events(
  provider,provider_event_id,event_type,provider_created_at,workspace_id,subscription_id,
  provider_subscription_id,payload_sha256,payload,processing_status
 ) values('paddle',p_event_id,p_event_type,p_event_created_at,v_order.workspace_id,v_order.id,
  p_provider_subscription_id,p_payload_sha256,coalesce(p_payload,'{}'::jsonb),'received')
 on conflict(provider,provider_event_id) do nothing;
 select * into v_event from public.workspace_subscription_provider_events
  where provider='paddle' and provider_event_id=p_event_id for update;
 if v_event.processing_status in ('completed','ignored') then
  return jsonb_build_object('ok',true,'already_processed',true,'outcome',v_event.processing_status);
 end if;
 if v_event.payload_sha256<>p_payload_sha256 or v_event.event_type<>p_event_type or v_event.subscription_id is distinct from v_order.id
  or v_event.provider_subscription_id is distinct from p_provider_subscription_id then
  return jsonb_build_object('ok',false,'reason','provider_event_id_payload_conflict');
 end if;
 if v_order.provider_event_created_at is not null and p_event_created_at<=v_order.provider_event_created_at then
  update public.workspace_subscription_provider_events set processing_status='ignored',outcome_code='stale_event',processed_at=now() where id=v_event.id;
  return jsonb_build_object('ok',true,'ignored',true,'reason','stale_event');
 end if;

 if p_event_type='subscription.canceled' then
  update public.subscriptions set cancel_at_period_end=true,cancellation_requested_at=now(),
   provider_order_status='canceled',provider_event_created_at=p_event_created_at,
   provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type in ('transaction.payment_failed','subscription.past_due') then
  update public.subscriptions set payment_status='failed',
   provider_payment_status=case when p_event_type='transaction.payment_failed' then 'FAILED' else 'PAST_DUE' end,
   grace_until=greatest(coalesce(grace_until,expires_at,now()),coalesce(expires_at,now())+interval '7 days'),
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type in ('subscription.paused','transaction.chargeback','transaction.refunded') then
  update public.subscriptions set provider_paused=(provider_paused or p_event_type in ('subscription.paused','transaction.chargeback')),
   payment_status=case when p_event_type='transaction.refunded' then 'refunded' else payment_status end,
   refund_status=case when p_event_type='transaction.refunded' then 'refunded' else refund_status end,
   refunded_at=case when p_event_type='transaction.refunded' then now() else refunded_at end,
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type='subscription.resumed' then
  update public.subscriptions set provider_paused=false,grace_until=null,
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type='transaction.completed' then
  v_applied:=public.apply_paddle_subscription_payment(
   v_order.id,p_provider_payment_id,p_provider_subscription_id,p_currency,p_subtotal_minor,p_total_minor,
   p_provider_order_status,p_provider_payment_status,coalesce(p_payload,'{}'::jsonb)
  );
  if coalesce((v_applied->>'ok')::boolean,false) is not true then
   update public.workspace_subscription_provider_events set processing_status='failed',outcome_code=coalesce(v_applied->>'reason','payment_not_applied') where id=v_event.id;
   return v_applied;
  end if;
  update public.subscriptions set provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),grace_until=null,provider_paused=false,updated_at=now()
   where id=v_order.id;
 end if;

 update public.workspace_subscription_provider_events set processing_status='completed',outcome_code='applied',processed_at=now() where id=v_event.id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(v_order.workspace_id,null,'subscription.provider_event_applied','subscription',v_order.id::text,
  jsonb_build_object('provider','paddle','event_id',p_event_id,'event_type',p_event_type,'provider_created_at',p_event_created_at,'payload_sha256',p_payload_sha256));
 return jsonb_build_object('ok',true,'already_applied',coalesce((v_applied->>'already_applied')::boolean,false),'already_processed',false);
end;
$function$;
revoke all on function public.apply_paddle_subscription_webhook_event(text,text,timestamptz,uuid,text,text,text,bigint,bigint,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.apply_paddle_subscription_webhook_event(text,text,timestamptz,uuid,text,text,text,bigint,bigint,text,text,jsonb,text) to service_role;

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
  select 1 from public.subscriptions s join public.plan_features f on f.plan=coalesce(s.internal_plan_key,s.tier::text)
  where s.workspace_id=p_workspace_id
   and not s.provider_paused
   and (s.status::text in ('active','trial') and ((s.expires_at is null or s.expires_at>now()) or s.grace_until>now()))
   and (s.started_at is null or s.started_at<=now())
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


-- 7) Versioned internal plan catalogue, provider price objects and idempotent usage events.
create table if not exists public.workspace_plan_catalogue (
 internal_plan_key text not null,
 plan_version integer not null check(plan_version between 1 and 1000),
 display_name text not null,
 lifecycle_status text not null default 'active' check(lifecycle_status in ('active','retired','draft')),
 effective_from timestamptz not null default now(),
 effective_until timestamptz,
 created_at timestamptz not null default now(),
 primary key(internal_plan_key,plan_version),
 check(effective_until is null or effective_until>effective_from)
);
create table if not exists public.workspace_plan_entitlement_map (
 internal_plan_key text not null,
 plan_version integer not null,
 feature_key text not null references public.workspace_entitlement_definitions(feature_key),
 enabled boolean not null default true,
 limit_value bigint,
 created_at timestamptz not null default now(),
 primary key(internal_plan_key,plan_version,feature_key),
 foreign key(internal_plan_key,plan_version) references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict,
 check(limit_value is null or limit_value>=0)
);
insert into public.workspace_entitlement_definitions(feature_key,description,metered)
select distinct feature,feature,false from public.plan_features
on conflict(feature_key) do nothing;
insert into public.workspace_plan_catalogue(internal_plan_key,plan_version,display_name,lifecycle_status)
select distinct plan,1,initcap(plan),'active' from public.plan_features
on conflict(internal_plan_key,plan_version) do nothing;
insert into public.workspace_plan_entitlement_map(internal_plan_key,plan_version,feature_key,enabled)
select plan,1,feature,allowed from public.plan_features
on conflict(internal_plan_key,plan_version,feature_key) do update set enabled=excluded.enabled;

alter table public.workspace_provider_price_objects
 add column if not exists plan_version integer not null default 1;
alter table public.workspace_provider_price_objects
 add constraint workspace_provider_price_plan_fk foreign key(internal_plan_key,plan_version)
 references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict,
 add constraint workspace_provider_price_country_currency_check check(
  (country_code='IN' and currency_code='INR') or (country_code='US' and currency_code='USD')
  or (country_code='GB' and currency_code='GBP') or (country_code='AE' and currency_code='AED')
  or (country_code='CA' and currency_code='CAD') or (country_code='AU' and currency_code='AUD')
  or (country_code='SG' and currency_code='SGD')
 );
alter table public.workspace_grandfathered_contracts
 add column if not exists plan_version integer not null default 1;
alter table public.workspace_grandfathered_contracts
 add constraint workspace_grandfathered_plan_fk foreign key(internal_plan_key,plan_version)
 references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict;
update public.subscriptions set internal_plan_key=tier::text where internal_plan_key is null;
alter table public.subscriptions
 add constraint subscriptions_internal_plan_fk foreign key(internal_plan_key,plan_version)
 references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict;

do $block$ declare t text; begin
 foreach t in array array['workspace_plan_catalogue','workspace_plan_entitlement_map'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
  execute format('create policy %I on public.%I for all to anon,authenticated using(false) with check(false)',t||'_deny_client_access',t);
 end loop;
end $block$;

create table if not exists public.workspace_usage_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 feature_key text not null references public.workspace_entitlement_definitions(feature_key),
 idempotency_key text not null check(length(btrim(idempotency_key)) between 1 and 200),
 units bigint not null check(units>0),
 period_start timestamptz not null,
 period_end timestamptz not null,
 resulting_usage bigint not null check(resulting_usage>=0),
 created_at timestamptz not null default now(),
 unique(workspace_id,feature_key,idempotency_key),
 check(period_end>period_start)
);
alter table public.workspace_usage_events enable row level security;
revoke all on public.workspace_usage_events from public,anon,authenticated;
grant all on public.workspace_usage_events to service_role;
create policy workspace_usage_events_deny_client_access on public.workspace_usage_events
 for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_consume_usage_v2(
 p_workspace_id text,p_feature_key text,p_units bigint,p_period_start timestamptz,p_period_end timestamptz,
 p_max_units bigint,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_existing public.workspace_usage_events%rowtype; v_used bigint;
begin
 if p_workspace_id is null or p_feature_key is null or p_units is null or p_units<=0
  or p_period_start is null or p_period_end is null or p_period_end<=p_period_start
  or p_max_units is null or p_max_units<0 or p_idempotency_key is null
  or length(btrim(p_idempotency_key)) not between 1 and 200 then
  return jsonb_build_object('ok',false,'reason','invalid_usage_request');
 end if;
 select * into v_existing from public.workspace_usage_events
  where workspace_id=p_workspace_id and feature_key=p_feature_key and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'used_units',v_existing.resulting_usage); end if;
 insert into public.workspace_usage_counters(workspace_id,feature_key,period_start,period_end,used_units)
 values(p_workspace_id,p_feature_key,p_period_start,p_period_end,0)
 on conflict(workspace_id,feature_key,period_start) do nothing;
 begin
  update public.workspace_usage_counters set used_units=used_units+p_units,updated_at=now()
   where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start
    and period_end=p_period_end and used_units+p_units<=p_max_units
   returning used_units into v_used;
  if not found then
   select used_units into v_used from public.workspace_usage_counters
    where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start;
   return jsonb_build_object('ok',false,'reason','usage_limit_exceeded','used_units',coalesce(v_used,0),'limit',p_max_units);
  end if;
  insert into public.workspace_usage_events(workspace_id,feature_key,idempotency_key,units,period_start,period_end,resulting_usage)
  values(p_workspace_id,p_feature_key,p_idempotency_key,p_units,p_period_start,p_period_end,v_used);
  return jsonb_build_object('ok',true,'duplicate',false,'used_units',v_used,'limit',p_max_units);
 exception when unique_violation then
  select * into v_existing from public.workspace_usage_events
   where workspace_id=p_workspace_id and feature_key=p_feature_key and idempotency_key=p_idempotency_key;
  select used_units into v_used from public.workspace_usage_counters
   where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start;
  return jsonb_build_object('ok',true,'duplicate',true,'used_units',coalesce(v_existing.resulting_usage,v_used));
 end;
end;
$function$;
revoke all on function public.main_workspace_consume_usage_v2(text,text,bigint,timestamptz,timestamptz,bigint,text) from public,anon,authenticated;
grant execute on function public.main_workspace_consume_usage_v2(text,text,bigint,timestamptz,timestamptz,bigint,text) to service_role;

create or replace function public.main_workspace_set_entitlement_override(
 p_workspace_id text,p_actor_id uuid,p_feature_key text,p_enabled boolean,p_reason text,p_expires_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_id uuid;
begin
 if p_actor_id is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active' and role='admin') then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_feature_key is null or not exists(select 1 from public.workspace_entitlement_definitions where feature_key=p_feature_key)
  or p_enabled is null or p_reason is null or length(btrim(p_reason)) not between 3 and 500
  or (p_expires_at is not null and p_expires_at<=now()) then
  return jsonb_build_object('ok',false,'reason','invalid_entitlement_override');
 end if;
 insert into public.workspace_entitlement_overrides(workspace_id,feature_key,enabled,starts_at,expires_at,reason,approved_by)
 values(p_workspace_id,p_feature_key,p_enabled,now(),p_expires_at,btrim(p_reason),p_actor_id) returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'entitlement.override.created','workspace_entitlement',v_id::text,
  jsonb_build_object('feature_key',p_feature_key,'enabled',p_enabled,'expires_at',p_expires_at,'reason',p_reason));
 return jsonb_build_object('ok',true,'override_id',v_id);
end;
$function$;
revoke all on function public.main_workspace_set_entitlement_override(text,uuid,text,boolean,text,timestamptz) from public,anon,authenticated;
grant execute on function public.main_workspace_set_entitlement_override(text,uuid,text,boolean,text,timestamptz) to service_role;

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
  select 1 from public.subscriptions s
  join public.workspace_plan_entitlement_map m on m.internal_plan_key=coalesce(s.internal_plan_key,s.tier::text) and m.plan_version=s.plan_version
  where s.workspace_id=p_workspace_id and m.feature_key=p_feature_key and m.enabled
   and not s.provider_paused
   and s.status::text in ('active','trial')
   and ((s.expires_at is null or s.expires_at>now()) or s.grace_until>now())
   and (s.started_at is null or s.started_at<=now())
 ) into v_allowed;
 if v_allowed then return true; end if;
 return exists(
  select 1 from public.workspace_grandfathered_contracts g
  join public.workspace_plan_entitlement_map m on m.internal_plan_key=g.internal_plan_key and m.plan_version=g.plan_version
  where g.workspace_id=p_workspace_id and m.feature_key=p_feature_key and m.enabled
   and g.starts_at<=now() and (g.ends_at is null or g.ends_at>now())
 );
end;
$function$;
revoke all on function public.main_workspace_has_entitlement(text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_has_entitlement(text,text) to service_role;

commit;
 then
  return jsonb_build_object('ok',false,'reason','invalid_provider_event');
 end if;
 if p_subscription_id is not null then
  select * into v_order from public.subscriptions where id=p_subscription_id and provider='paddle' and gateway='paddle' for update;
 elsif p_provider_subscription_id is not null then
  select * into v_order from public.subscriptions where provider='paddle' and gateway='paddle'
   and provider_subscription_id=p_provider_subscription_id for update;
 end if;
 if v_order.id is null then return jsonb_build_object('ok',false,'reason','subscription_not_found'); end if;
 if p_provider_subscription_id is not null and v_order.provider_subscription_id is not null
  and v_order.provider_subscription_id<>p_provider_subscription_id then
  return jsonb_build_object('ok',false,'reason','provider_subscription_mismatch');
 end if;

 insert into public.workspace_subscription_provider_events(
  provider,provider_event_id,event_type,provider_created_at,workspace_id,subscription_id,
  provider_subscription_id,payload_sha256,payload,processing_status
 ) values('paddle',p_event_id,p_event_type,p_event_created_at,v_order.workspace_id,v_order.id,
  p_provider_subscription_id,p_payload_sha256,coalesce(p_payload,'{}'::jsonb),'received')
 on conflict(provider,provider_event_id) do nothing;
 select * into v_event from public.workspace_subscription_provider_events
  where provider='paddle' and provider_event_id=p_event_id for update;
 if v_event.processing_status in ('completed','ignored') then
  return jsonb_build_object('ok',true,'already_processed',true,'outcome',v_event.processing_status);
 end if;
 if v_event.payload_sha256<>p_payload_sha256 or v_event.event_type<>p_event_type or v_event.subscription_id is distinct from v_order.id
  or v_event.provider_subscription_id is distinct from p_provider_subscription_id then
  return jsonb_build_object('ok',false,'reason','provider_event_id_payload_conflict');
 end if;
 if v_order.provider_event_created_at is not null and p_event_created_at<=v_order.provider_event_created_at then
  update public.workspace_subscription_provider_events set processing_status='ignored',outcome_code='stale_event',processed_at=now() where id=v_event.id;
  return jsonb_build_object('ok',true,'ignored',true,'reason','stale_event');
 end if;

 if p_event_type='subscription.canceled' then
  update public.subscriptions set cancel_at_period_end=true,cancellation_requested_at=now(),
   provider_order_status='canceled',provider_event_created_at=p_event_created_at,
   provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type in ('transaction.payment_failed','subscription.past_due') then
  update public.subscriptions set payment_status='failed',
   provider_payment_status=case when p_event_type='transaction.payment_failed' then 'FAILED' else 'PAST_DUE' end,
   grace_until=greatest(coalesce(grace_until,expires_at,now()),coalesce(expires_at,now())+interval '7 days'),
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type in ('subscription.paused','transaction.chargeback','transaction.refunded') then
  update public.subscriptions set provider_paused=(provider_paused or p_event_type in ('subscription.paused','transaction.chargeback')),
   payment_status=case when p_event_type='transaction.refunded' then 'refunded' else payment_status end,
   refund_status=case when p_event_type='transaction.refunded' then 'refunded' else refund_status end,
   refunded_at=case when p_event_type='transaction.refunded' then now() else refunded_at end,
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type='subscription.resumed' then
  update public.subscriptions set provider_paused=false,grace_until=null,
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type='transaction.completed' then
  v_applied:=public.apply_paddle_subscription_payment(
   v_order.id,p_provider_payment_id,p_provider_subscription_id,p_currency,p_subtotal_minor,p_total_minor,
   p_provider_order_status,p_provider_payment_status,coalesce(p_payload,'{}'::jsonb)
  );
  if coalesce((v_applied->>'ok')::boolean,false) is not true then
   update public.workspace_subscription_provider_events set processing_status='failed',outcome_code=coalesce(v_applied->>'reason','payment_not_applied') where id=v_event.id;
   return v_applied;
  end if;
  update public.subscriptions set provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),grace_until=null,provider_paused=false,updated_at=now()
   where id=v_order.id;
 end if;

 update public.workspace_subscription_provider_events set processing_status='completed',outcome_code='applied',processed_at=now() where id=v_event.id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(v_order.workspace_id,null,'subscription.provider_event_applied','subscription',v_order.id::text,
  jsonb_build_object('provider','paddle','event_id',p_event_id,'event_type',p_event_type,'provider_created_at',p_event_created_at,'payload_sha256',p_payload_sha256));
 return jsonb_build_object('ok',true,'already_applied',coalesce((v_applied->>'already_applied')::boolean,false),'already_processed',false);
end;
$function$;
revoke all on function public.apply_paddle_subscription_webhook_event(text,text,timestamptz,uuid,text,text,text,bigint,bigint,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.apply_paddle_subscription_webhook_event(text,text,timestamptz,uuid,text,text,text,bigint,bigint,text,text,jsonb,text) to service_role;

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
  select 1 from public.subscriptions s join public.plan_features f on f.plan=coalesce(s.internal_plan_key,s.tier::text)
  where s.workspace_id=p_workspace_id
   and not s.provider_paused
   and (s.status::text in ('active','trial') and ((s.expires_at is null or s.expires_at>now()) or s.grace_until>now()))
   and (s.started_at is null or s.started_at<=now())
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

commit;
),
 payload jsonb not null default '{}'::jsonb,
 processing_status text not null default 'received' check(processing_status in ('received','completed','ignored','failed')),
 outcome_code text,
 processed_at timestamptz,
 created_at timestamptz not null default now(),
 unique(provider,provider_event_id),
 check(jsonb_typeof(payload)='object')
);
create index if not exists workspace_subscription_events_subscription_idx
 on public.workspace_subscription_provider_events(provider,subscription_id,provider_created_at desc);
create index if not exists workspace_subscription_events_status_idx
 on public.workspace_subscription_provider_events(provider,processing_status,created_at);
alter table public.workspace_subscription_provider_events enable row level security;
revoke all on public.workspace_subscription_provider_events from public,anon,authenticated;
grant all on public.workspace_subscription_provider_events to service_role;
create policy workspace_subscription_provider_events_deny_client_access on public.workspace_subscription_provider_events
 for all to anon,authenticated using(false) with check(false);

create or replace function public.apply_paddle_subscription_webhook_event(
 p_event_id text,p_event_type text,p_event_created_at timestamptz,p_subscription_id uuid,
 p_provider_subscription_id text,p_provider_payment_id text,p_currency text,
 p_subtotal_minor bigint,p_total_minor bigint,p_provider_order_status text,p_provider_payment_status text,
 p_payload jsonb,p_payload_sha256 text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $function$
declare v_order public.subscriptions%rowtype; v_event public.workspace_subscription_provider_events%rowtype; v_applied jsonb;
begin
 if p_event_id is null or length(btrim(p_event_id)) not between 1 and 200
  or p_event_type not in ('transaction.completed','transaction.payment_failed','transaction.refunded','transaction.chargeback','subscription.canceled','subscription.past_due','subscription.paused','subscription.resumed')
  or p_event_created_at is null or jsonb_typeof(coalesce(p_payload,'{}'::jsonb))<>'object'
  or p_payload_sha256 is null or p_payload_sha256 !~ '^[a-f0-9]{64} then
  return jsonb_build_object('ok',false,'reason','invalid_provider_event');
 end if;
 if p_subscription_id is not null then
  select * into v_order from public.subscriptions where id=p_subscription_id and provider='paddle' and gateway='paddle' for update;
 elsif p_provider_subscription_id is not null then
  select * into v_order from public.subscriptions where provider='paddle' and gateway='paddle'
   and provider_subscription_id=p_provider_subscription_id for update;
 end if;
 if v_order.id is null then return jsonb_build_object('ok',false,'reason','subscription_not_found'); end if;
 if p_provider_subscription_id is not null and v_order.provider_subscription_id is not null
  and v_order.provider_subscription_id<>p_provider_subscription_id then
  return jsonb_build_object('ok',false,'reason','provider_subscription_mismatch');
 end if;

 insert into public.workspace_subscription_provider_events(
  provider,provider_event_id,event_type,provider_created_at,workspace_id,subscription_id,
  provider_subscription_id,payload_sha256,payload,processing_status
 ) values('paddle',p_event_id,p_event_type,p_event_created_at,v_order.workspace_id,v_order.id,
  p_provider_subscription_id,p_payload_sha256,coalesce(p_payload,'{}'::jsonb),'received')
 on conflict(provider,provider_event_id) do nothing;
 select * into v_event from public.workspace_subscription_provider_events
  where provider='paddle' and provider_event_id=p_event_id for update;
 if v_event.processing_status in ('completed','ignored') then
  return jsonb_build_object('ok',true,'already_processed',true,'outcome',v_event.processing_status);
 end if;
 if v_event.payload_sha256<>p_payload_sha256 or v_event.event_type<>p_event_type or v_event.subscription_id is distinct from v_order.id
  or v_event.provider_subscription_id is distinct from p_provider_subscription_id then
  return jsonb_build_object('ok',false,'reason','provider_event_id_payload_conflict');
 end if;
 if v_order.provider_event_created_at is not null and p_event_created_at<=v_order.provider_event_created_at then
  update public.workspace_subscription_provider_events set processing_status='ignored',outcome_code='stale_event',processed_at=now() where id=v_event.id;
  return jsonb_build_object('ok',true,'ignored',true,'reason','stale_event');
 end if;

 if p_event_type='subscription.canceled' then
  update public.subscriptions set cancel_at_period_end=true,cancellation_requested_at=now(),
   provider_order_status='canceled',provider_event_created_at=p_event_created_at,
   provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type in ('transaction.payment_failed','subscription.past_due') then
  update public.subscriptions set payment_status='failed',
   provider_payment_status=case when p_event_type='transaction.payment_failed' then 'FAILED' else 'PAST_DUE' end,
   grace_until=greatest(coalesce(grace_until,expires_at,now()),coalesce(expires_at,now())+interval '7 days'),
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type in ('subscription.paused','transaction.chargeback','transaction.refunded') then
  update public.subscriptions set provider_paused=(provider_paused or p_event_type in ('subscription.paused','transaction.chargeback')),
   payment_status=case when p_event_type='transaction.refunded' then 'refunded' else payment_status end,
   refund_status=case when p_event_type='transaction.refunded' then 'refunded' else refund_status end,
   refunded_at=case when p_event_type='transaction.refunded' then now() else refunded_at end,
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type='subscription.resumed' then
  update public.subscriptions set provider_paused=false,grace_until=null,
   provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),updated_at=now()
  where id=v_order.id;
 elsif p_event_type='transaction.completed' then
  v_applied:=public.apply_paddle_subscription_payment(
   v_order.id,p_provider_payment_id,p_provider_subscription_id,p_currency,p_subtotal_minor,p_total_minor,
   p_provider_order_status,p_provider_payment_status,coalesce(p_payload,'{}'::jsonb)
  );
  if coalesce((v_applied->>'ok')::boolean,false) is not true then
   update public.workspace_subscription_provider_events set processing_status='failed',outcome_code=coalesce(v_applied->>'reason','payment_not_applied') where id=v_event.id;
   return v_applied;
  end if;
  update public.subscriptions set provider_event_created_at=p_event_created_at,provider_state_reconciled_at=now(),grace_until=null,provider_paused=false,updated_at=now()
   where id=v_order.id;
 end if;

 update public.workspace_subscription_provider_events set processing_status='completed',outcome_code='applied',processed_at=now() where id=v_event.id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(v_order.workspace_id,null,'subscription.provider_event_applied','subscription',v_order.id::text,
  jsonb_build_object('provider','paddle','event_id',p_event_id,'event_type',p_event_type,'provider_created_at',p_event_created_at,'payload_sha256',p_payload_sha256));
 return jsonb_build_object('ok',true,'already_applied',coalesce((v_applied->>'already_applied')::boolean,false),'already_processed',false);
end;
$function$;
revoke all on function public.apply_paddle_subscription_webhook_event(text,text,timestamptz,uuid,text,text,text,bigint,bigint,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.apply_paddle_subscription_webhook_event(text,text,timestamptz,uuid,text,text,text,bigint,bigint,text,text,jsonb,text) to service_role;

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
  select 1 from public.subscriptions s join public.plan_features f on f.plan=coalesce(s.internal_plan_key,s.tier::text)
  where s.workspace_id=p_workspace_id
   and not s.provider_paused
   and (s.status::text in ('active','trial') and ((s.expires_at is null or s.expires_at>now()) or s.grace_until>now()))
   and (s.started_at is null or s.started_at<=now())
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


-- 7) Versioned internal plan catalogue, provider price objects and idempotent usage events.
create table if not exists public.workspace_plan_catalogue (
 internal_plan_key text not null,
 plan_version integer not null check(plan_version between 1 and 1000),
 display_name text not null,
 lifecycle_status text not null default 'active' check(lifecycle_status in ('active','retired','draft')),
 effective_from timestamptz not null default now(),
 effective_until timestamptz,
 created_at timestamptz not null default now(),
 primary key(internal_plan_key,plan_version),
 check(effective_until is null or effective_until>effective_from)
);
create table if not exists public.workspace_plan_entitlement_map (
 internal_plan_key text not null,
 plan_version integer not null,
 feature_key text not null references public.workspace_entitlement_definitions(feature_key),
 enabled boolean not null default true,
 limit_value bigint,
 created_at timestamptz not null default now(),
 primary key(internal_plan_key,plan_version,feature_key),
 foreign key(internal_plan_key,plan_version) references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict,
 check(limit_value is null or limit_value>=0)
);
insert into public.workspace_entitlement_definitions(feature_key,description,metered)
select distinct feature,feature,false from public.plan_features
on conflict(feature_key) do nothing;
insert into public.workspace_plan_catalogue(internal_plan_key,plan_version,display_name,lifecycle_status)
select distinct plan,1,initcap(plan),'active' from public.plan_features
on conflict(internal_plan_key,plan_version) do nothing;
insert into public.workspace_plan_entitlement_map(internal_plan_key,plan_version,feature_key,enabled)
select plan,1,feature,allowed from public.plan_features
on conflict(internal_plan_key,plan_version,feature_key) do update set enabled=excluded.enabled;

alter table public.workspace_provider_price_objects
 add column if not exists plan_version integer not null default 1;
alter table public.workspace_provider_price_objects
 add constraint workspace_provider_price_plan_fk foreign key(internal_plan_key,plan_version)
 references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict,
 add constraint workspace_provider_price_country_currency_check check(
  (country_code='IN' and currency_code='INR') or (country_code='US' and currency_code='USD')
  or (country_code='GB' and currency_code='GBP') or (country_code='AE' and currency_code='AED')
  or (country_code='CA' and currency_code='CAD') or (country_code='AU' and currency_code='AUD')
  or (country_code='SG' and currency_code='SGD')
 );
alter table public.workspace_grandfathered_contracts
 add column if not exists plan_version integer not null default 1;
alter table public.workspace_grandfathered_contracts
 add constraint workspace_grandfathered_plan_fk foreign key(internal_plan_key,plan_version)
 references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict;
update public.subscriptions set internal_plan_key=tier::text where internal_plan_key is null;
alter table public.subscriptions
 add constraint subscriptions_internal_plan_fk foreign key(internal_plan_key,plan_version)
 references public.workspace_plan_catalogue(internal_plan_key,plan_version) on delete restrict;

do $block$ declare t text; begin
 foreach t in array array['workspace_plan_catalogue','workspace_plan_entitlement_map'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
  execute format('create policy %I on public.%I for all to anon,authenticated using(false) with check(false)',t||'_deny_client_access',t);
 end loop;
end $block$;

create table if not exists public.workspace_usage_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 feature_key text not null references public.workspace_entitlement_definitions(feature_key),
 idempotency_key text not null check(length(btrim(idempotency_key)) between 1 and 200),
 units bigint not null check(units>0),
 period_start timestamptz not null,
 period_end timestamptz not null,
 resulting_usage bigint not null check(resulting_usage>=0),
 created_at timestamptz not null default now(),
 unique(workspace_id,feature_key,idempotency_key),
 check(period_end>period_start)
);
alter table public.workspace_usage_events enable row level security;
revoke all on public.workspace_usage_events from public,anon,authenticated;
grant all on public.workspace_usage_events to service_role;
create policy workspace_usage_events_deny_client_access on public.workspace_usage_events
 for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_consume_usage_v2(
 p_workspace_id text,p_feature_key text,p_units bigint,p_period_start timestamptz,p_period_end timestamptz,
 p_max_units bigint,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_existing public.workspace_usage_events%rowtype; v_used bigint;
begin
 if p_workspace_id is null or p_feature_key is null or p_units is null or p_units<=0
  or p_period_start is null or p_period_end is null or p_period_end<=p_period_start
  or p_max_units is null or p_max_units<0 or p_idempotency_key is null
  or length(btrim(p_idempotency_key)) not between 1 and 200 then
  return jsonb_build_object('ok',false,'reason','invalid_usage_request');
 end if;
 select * into v_existing from public.workspace_usage_events
  where workspace_id=p_workspace_id and feature_key=p_feature_key and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'used_units',v_existing.resulting_usage); end if;
 insert into public.workspace_usage_counters(workspace_id,feature_key,period_start,period_end,used_units)
 values(p_workspace_id,p_feature_key,p_period_start,p_period_end,0)
 on conflict(workspace_id,feature_key,period_start) do nothing;
 begin
  update public.workspace_usage_counters set used_units=used_units+p_units,updated_at=now()
   where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start
    and period_end=p_period_end and used_units+p_units<=p_max_units
   returning used_units into v_used;
  if not found then
   select used_units into v_used from public.workspace_usage_counters
    where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start;
   return jsonb_build_object('ok',false,'reason','usage_limit_exceeded','used_units',coalesce(v_used,0),'limit',p_max_units);
  end if;
  insert into public.workspace_usage_events(workspace_id,feature_key,idempotency_key,units,period_start,period_end,resulting_usage)
  values(p_workspace_id,p_feature_key,p_idempotency_key,p_units,p_period_start,p_period_end,v_used);
  return jsonb_build_object('ok',true,'duplicate',false,'used_units',v_used,'limit',p_max_units);
 exception when unique_violation then
  select * into v_existing from public.workspace_usage_events
   where workspace_id=p_workspace_id and feature_key=p_feature_key and idempotency_key=p_idempotency_key;
  select used_units into v_used from public.workspace_usage_counters
   where workspace_id=p_workspace_id and feature_key=p_feature_key and period_start=p_period_start;
  return jsonb_build_object('ok',true,'duplicate',true,'used_units',coalesce(v_existing.resulting_usage,v_used));
 end;
end;
$function$;
revoke all on function public.main_workspace_consume_usage_v2(text,text,bigint,timestamptz,timestamptz,bigint,text) from public,anon,authenticated;
grant execute on function public.main_workspace_consume_usage_v2(text,text,bigint,timestamptz,timestamptz,bigint,text) to service_role;

create or replace function public.main_workspace_set_entitlement_override(
 p_workspace_id text,p_actor_id uuid,p_feature_key text,p_enabled boolean,p_reason text,p_expires_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_id uuid;
begin
 if p_actor_id is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_actor_id and status='active' and role='admin') then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_feature_key is null or not exists(select 1 from public.workspace_entitlement_definitions where feature_key=p_feature_key)
  or p_enabled is null or p_reason is null or length(btrim(p_reason)) not between 3 and 500
  or (p_expires_at is not null and p_expires_at<=now()) then
  return jsonb_build_object('ok',false,'reason','invalid_entitlement_override');
 end if;
 insert into public.workspace_entitlement_overrides(workspace_id,feature_key,enabled,starts_at,expires_at,reason,approved_by)
 values(p_workspace_id,p_feature_key,p_enabled,now(),p_expires_at,btrim(p_reason),p_actor_id) returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_actor_id,'entitlement.override.created','workspace_entitlement',v_id::text,
  jsonb_build_object('feature_key',p_feature_key,'enabled',p_enabled,'expires_at',p_expires_at,'reason',p_reason));
 return jsonb_build_object('ok',true,'override_id',v_id);
end;
$function$;
revoke all on function public.main_workspace_set_entitlement_override(text,uuid,text,boolean,text,timestamptz) from public,anon,authenticated;
grant execute on function public.main_workspace_set_entitlement_override(text,uuid,text,boolean,text,timestamptz) to service_role;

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
  select 1 from public.subscriptions s
  join public.workspace_plan_entitlement_map m on m.internal_plan_key=coalesce(s.internal_plan_key,s.tier::text) and m.plan_version=s.plan_version
  where s.workspace_id=p_workspace_id and m.feature_key=p_feature_key and m.enabled
   and not s.provider_paused
   and s.status::text in ('active','trial')
   and ((s.expires_at is null or s.expires_at>now()) or s.grace_until>now())
   and (s.started_at is null or s.started_at<=now())
 ) into v_allowed;
 if v_allowed then return true; end if;
 return exists(
  select 1 from public.workspace_grandfathered_contracts g
  join public.workspace_plan_entitlement_map m on m.internal_plan_key=g.internal_plan_key and m.plan_version=g.plan_version
  where g.workspace_id=p_workspace_id and m.feature_key=p_feature_key and m.enabled
   and g.starts_at<=now() and (g.ends_at is null or g.ends_at>now())
 );
end;
$function$;
revoke all on function public.main_workspace_has_entitlement(text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_has_entitlement(text,text) to service_role;

commit;
