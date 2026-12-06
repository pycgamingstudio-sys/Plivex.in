begin;

create table public.workspace_automation_lead_proposals (
  task_id uuid primary key references public.workspace_automation_tasks(id) on delete cascade,
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  lead_id uuid not null,
  requested_by uuid not null references auth.users(id),
  snapshot_hash text not null,
  target_stage text not null,
  status text not null default 'pending' check(status in ('pending','applied','rejected','stale')),
  expires_at timestamptz not null default (now()+interval '7 days'),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index workspace_automation_lead_proposals_pending_idx
  on public.workspace_automation_lead_proposals(workspace_id,created_at desc) where status='pending';
alter table public.workspace_automation_lead_proposals enable row level security;
revoke all on public.workspace_automation_lead_proposals from public,anon,authenticated;
grant select on public.workspace_automation_lead_proposals to service_role;
create policy workspace_automation_lead_proposals_deny_client on public.workspace_automation_lead_proposals
  for all to anon,authenticated using(false) with check(false);

create function public.main_workspace_qualification_stage(p_workspace_id text)
returns text language sql stable security invoker set search_path=pg_catalog,public
as $$
  select coalesce((
    select name from public.workspace_crm_stages
    where workspace_id=p_workspace_id and is_active and not (is_won or is_lost) and lower(name)='qualified'
  ),case when not exists(select 1 from public.workspace_crm_stages
    where workspace_id=p_workspace_id and is_active) then 'Qualified' end);
$$;
revoke all on function public.main_workspace_qualification_stage(text) from public,anon,authenticated;

create function public.queue_main_workspace_lead_qualification()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $$
begin
  insert into public.workspace_automation_lead_proposals(task_id,workspace_id,lead_id,requested_by,snapshot_hash,target_stage)
    select new.id,new.workspace_id,l.id,r.created_by,md5(to_jsonb(l)::text),s.name
    from public.workspace_automation_rules r
    join public.workspace_event_outbox e on e.workspace_id=r.workspace_id and e.id=new.source_event_id
    join public.leads l on l.workspace_id=e.workspace_id and l.id::text=e.entity_id
    cross join lateral (select public.main_workspace_qualification_stage(new.workspace_id) as name) s
    where r.workspace_id=new.workspace_id and r.id=new.rule_id and r.is_active
      and r.action_config @> '{"propose_lead_qualification":true}' and r.event_type='lead.created'
      and e.event_type='lead.created' and e.entity_type='lead' and lower(l.stage) in ('new','new lead') and s.name is not null
    on conflict (task_id) do nothing;
  return new;
end;
$$;
revoke all on function public.queue_main_workspace_lead_qualification() from public,anon,authenticated;
create trigger workspace_automation_queue_lead_qualification after insert on public.workspace_automation_tasks
  for each row execute function public.queue_main_workspace_lead_qualification();

create function public.main_workspace_list_automation_lead_proposals(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_rows jsonb;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_actor,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc),'[]') into v_rows
  from (
    select a.task_id,a.lead_id,a.requested_by,a.created_at,a.expires_at,a.target_stage,l.name as lead_name,t.title,
      case when a.status='pending' and a.expires_at<=now() then 'expired' else a.status end as status
    from public.workspace_automation_lead_proposals a
    join public.workspace_automation_tasks t on t.workspace_id=a.workspace_id and t.id=a.task_id
    left join public.leads l on l.workspace_id=a.workspace_id and l.id=a.lead_id
    where a.workspace_id=p_workspace_id order by a.created_at desc limit 100
  ) p;
  return jsonb_build_object('ok',true,'proposals',v_rows);
end;
$$;

create function public.main_workspace_decide_automation_lead_proposal(
  p_workspace_id text,p_task_id uuid,p_decision text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_proposal public.workspace_automation_lead_proposals%rowtype;
  v_updated uuid;
  v_status text;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role])
    or not public.main_workspace_user_has_permission(p_workspace_id,v_actor,'approval.decide')
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_actor,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_decision is null or p_decision not in ('approve','reject') then
    return jsonb_build_object('ok',false,'reason','invalid_decision');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':crm-stages',0));
  select * into v_proposal from public.workspace_automation_lead_proposals
    where workspace_id=p_workspace_id and task_id=p_task_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','proposal_not_found'); end if;
  if v_proposal.requested_by=v_actor then return jsonb_build_object('ok',false,'reason','self_approval_blocked'); end if;
  if v_proposal.status<>'pending' then
    if v_proposal.decided_by=v_actor and ((p_decision='approve' and v_proposal.status='applied')
      or (p_decision='reject' and v_proposal.status='rejected')) then
      return jsonb_build_object('ok',true,'status',v_proposal.status,'duplicate',true);
    end if;
    return jsonb_build_object('ok',false,'reason','proposal_already_decided');
  end if;
  if p_decision='reject' then
    v_status:='rejected';
  elsif v_proposal.expires_at<=now()
    or public.main_workspace_qualification_stage(p_workspace_id) is distinct from v_proposal.target_stage
    or not exists(
    select 1 from public.workspace_automation_tasks t join public.workspace_automation_rules r
      on r.workspace_id=t.workspace_id and r.id=t.rule_id
    where t.workspace_id=p_workspace_id and t.id=p_task_id and t.status='open' and r.is_active
    for share of r,t
  ) then
    v_status:='stale';
  else
    update public.leads l set stage=v_proposal.target_stage,updated_at=now()
    where l.workspace_id=p_workspace_id and l.id=v_proposal.lead_id and lower(l.stage) in ('new','new lead')
      and md5(to_jsonb(l)::text)=v_proposal.snapshot_hash returning l.id into v_updated;
    v_status:=case when v_updated is null then 'stale' else 'applied' end;
  end if;
  update public.workspace_automation_lead_proposals set status=v_status,decided_by=v_actor,decided_at=now()
    where workspace_id=p_workspace_id and task_id=p_task_id;
  update public.workspace_automation_tasks set status=case when v_status='applied' then 'completed' else 'dismissed' end,completed_at=now()
    where workspace_id=p_workspace_id and id=p_task_id and status='open';
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_actor,'automation.lead_qualification_'||v_status,'lead',v_proposal.lead_id::text,
      jsonb_build_object('task_id',p_task_id,'requested_by',v_proposal.requested_by,'decision',p_decision));
  return jsonb_build_object('ok',true,'status',v_status);
end;
$$;
revoke all on function public.main_workspace_list_automation_lead_proposals(text),
  public.main_workspace_decide_automation_lead_proposal(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_list_automation_lead_proposals(text),
  public.main_workspace_decide_automation_lead_proposal(text,uuid,text) to authenticated;

commit;
