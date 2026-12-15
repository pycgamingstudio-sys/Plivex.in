-- Part 1: global accounting-period locks and auditable reversal links.
-- Additive only. No existing journal rows are changed.
begin;

create table if not exists global.accounting_periods (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references global.workspaces(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  status text not null default 'closed' check (status in ('closed','reopened')),
  close_reason text check (close_reason is null or length(btrim(close_reason)) <= 500),
  closed_by uuid references auth.users(id) on delete restrict,
  closed_at timestamptz,
  reopened_by uuid references auth.users(id) on delete restrict,
  reopened_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, period_start),
  check (period_start = date_trunc('month', period_start)::date),
  check (period_end = (date_trunc('month', period_start) + interval '1 month - 1 day')::date),
  check (period_end >= period_start),
  check ((status='closed' and closed_by is not null and closed_at is not null) or status='reopened')
);
create index if not exists global_accounting_periods_status_idx
  on global.accounting_periods(workspace_id,status,period_start desc);

alter table global.accounting_periods enable row level security;
drop policy if exists global_accounting_periods_member_read on global.accounting_periods;
create policy global_accounting_periods_member_read on global.accounting_periods
  for select to authenticated using (global.is_workspace_member(workspace_id));
revoke all on global.accounting_periods from public,anon,authenticated;
grant select on global.accounting_periods to authenticated;
grant all on global.accounting_periods to service_role;

create table if not exists global.accounting_period_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references global.workspaces(id) on delete cascade,
  period_id uuid not null references global.accounting_periods(id) on delete restrict,
  action text not null check(action in ('closed','reopened')),
  actor_id uuid not null references auth.users(id) on delete restrict,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists global_accounting_period_events_period_idx
  on global.accounting_period_events(workspace_id,period_id,created_at desc);
alter table global.accounting_period_events enable row level security;
drop policy if exists global_accounting_period_events_member_read on global.accounting_period_events;
create policy global_accounting_period_events_member_read on global.accounting_period_events
  for select to authenticated using (global.is_workspace_member(workspace_id));
revoke all on global.accounting_period_events from public,anon,authenticated;
grant select on global.accounting_period_events to authenticated;
grant all on global.accounting_period_events to service_role;

create or replace function global.audit_accounting_period_change()
returns trigger language plpgsql security definer
set search_path=pg_catalog,global
as $function$
declare
  v_actor uuid;
  v_action text;
begin
  v_actor:=case when tg_op='INSERT' then new.closed_by
    when new.status='reopened' then new.reopened_by else new.closed_by end;
  v_action:=case when new.status='reopened' then 'reopened' else 'closed' end;
  if v_actor is null then
    raise exception using errcode='23502',message='accounting_period_actor_required';
  end if;
  insert into global.accounting_period_events(workspace_id,period_id,action,actor_id,reason)
  values(new.workspace_id,new.id,v_action,v_actor,new.close_reason);
  return new;
end;
$function$;
revoke all on function global.audit_accounting_period_change() from public,anon,authenticated;
drop trigger if exists global_accounting_period_audit on global.accounting_periods;
create trigger global_accounting_period_audit
  after insert or update of status on global.accounting_periods
  for each row execute function global.audit_accounting_period_change();

create or replace function global.guard_closed_accounting_period()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,global
as $function$
declare v_period_start date;
begin
  v_period_start:=date_trunc('month',new.entry_date)::date;
  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text||':'||to_char(v_period_start,'YYYY-MM'),0));
  if exists (
    select 1 from global.accounting_periods p
    where p.workspace_id=new.workspace_id
      and p.period_start=v_period_start and p.status='closed'
  ) then
    raise exception using errcode='55000',message='accounting_period_closed';
  end if;
  return new;
end;
$function$;
revoke all on function global.guard_closed_accounting_period() from public,anon,authenticated;
drop trigger if exists global_journal_period_lock on global.journal_entries;
create trigger global_journal_period_lock
  before insert on global.journal_entries
  for each row execute function global.guard_closed_accounting_period();

create or replace function global.close_accounting_period(
  p_workspace_id uuid,p_period_start date,p_reason text default null
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,global
as $function$
declare
  v_user uuid:=auth.uid();
  v_start date;
  v_end date;
  v_role text;
  v_unbalanced integer:=0;
  v_count integer:=0;
  v_id uuid;
begin
  if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
  select role into v_role from global.workspace_members
    where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
  if v_role is null or v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','admin_required'); end if;
  if p_period_start is null or length(coalesce(p_reason,''))>500 then
    return jsonb_build_object('ok',false,'reason','invalid_period');
  end if;
  v_start:=date_trunc('month',p_period_start)::date;
  v_end:=(date_trunc('month',p_period_start)+interval '1 month - 1 day')::date;
  if p_period_start<>v_start then return jsonb_build_object('ok',false,'reason','period_must_start_on_first_day'); end if;
  if v_end>=current_date then return jsonb_build_object('ok',false,'reason','period_not_completed'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':'||to_char(v_start,'YYYY-MM'),0));
  select count(*) into v_unbalanced
  from (
    select j.id
    from global.journal_entries j
    left join global.journal_entry_lines l
      on l.workspace_id=j.workspace_id and l.journal_entry_id=j.id
    where j.workspace_id=p_workspace_id and j.entry_date between v_start and v_end
    group by j.id
    having count(l.id)<2 or coalesce(sum(l.debit_minor),0)<=0
       or coalesce(sum(l.debit_minor),0)<>coalesce(sum(l.credit_minor),0)
  ) invalid_entries;
  if v_unbalanced>0 then
    return jsonb_build_object('ok',false,'reason','posted_journal_unbalanced','unbalanced_count',v_unbalanced);
  end if;
  select count(*) into v_count from global.journal_entries
    where workspace_id=p_workspace_id and entry_date between v_start and v_end;
  insert into global.accounting_periods(
    workspace_id,period_start,period_end,status,close_reason,closed_by,closed_at,
    reopened_by,reopened_at,updated_at
  ) values(p_workspace_id,v_start,v_end,'closed',nullif(btrim(p_reason),''),v_user,now(),null,null,now())
  on conflict(workspace_id,period_start) do update set
    period_end=excluded.period_end,status='closed',close_reason=excluded.close_reason,
    closed_by=excluded.closed_by,closed_at=excluded.closed_at,
    reopened_by=null,reopened_at=null,updated_at=now()
  returning id into v_id;
  return jsonb_build_object('ok',true,'period_id',v_id,'status','closed',
    'period_start',v_start,'period_end',v_end,'posted_entry_count',v_count);
end;
$function$;

create or replace function global.reopen_accounting_period(
  p_workspace_id uuid,p_period_start date,p_reason text
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,global
as $function$
declare
  v_user uuid:=auth.uid();
  v_role text;
  v_start date;
  v_id uuid;
begin
  if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
  select role into v_role from global.workspace_members
    where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
  if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','admin_required'); end if;
  if p_period_start is null or length(btrim(coalesce(p_reason,'')))<5 or length(p_reason)>500 then
    return jsonb_build_object('ok',false,'reason','reopen_reason_required');
  end if;
  v_start:=date_trunc('month',p_period_start)::date;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':'||to_char(v_start,'YYYY-MM'),0));
  update global.accounting_periods set status='reopened',reopened_by=v_user,
    reopened_at=now(),close_reason=left('Reopened: '||btrim(p_reason),500),updated_at=now()
  where workspace_id=p_workspace_id and period_start=v_start and status='closed'
  returning id into v_id;
  if v_id is null then return jsonb_build_object('ok',false,'reason','closed_period_not_found'); end if;
  return jsonb_build_object('ok',true,'period_id',v_id,'status','reopened','period_start',v_start);
end;
$function$;

revoke all on function global.close_accounting_period(uuid,date,text) from public,anon;
revoke all on function global.reopen_accounting_period(uuid,date,text) from public,anon;
grant execute on function global.close_accounting_period(uuid,date,text) to authenticated;
grant execute on function global.reopen_accounting_period(uuid,date,text) to authenticated;

-- Reversal metadata is stored separately because posted journal rows are immutable.
create table if not exists global.journal_reversals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references global.workspaces(id) on delete cascade,
  original_entry_id uuid not null,
  reversal_entry_id uuid not null,
  reason text not null check(length(btrim(reason)) between 5 and 500),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,original_entry_id),
  unique(workspace_id,reversal_entry_id),
  foreign key(workspace_id,original_entry_id)
    references global.journal_entries(workspace_id,id) on delete restrict,
  foreign key(workspace_id,reversal_entry_id)
    references global.journal_entries(workspace_id,id) on delete restrict,
  check(original_entry_id<>reversal_entry_id)
);
alter table global.journal_reversals enable row level security;
drop policy if exists global_journal_reversals_member_read on global.journal_reversals;
create policy global_journal_reversals_member_read on global.journal_reversals
  for select to authenticated using (global.is_workspace_member(workspace_id));
revoke all on global.journal_reversals from public,anon,authenticated;
grant select on global.journal_reversals to authenticated;
grant all on global.journal_reversals to service_role;

create or replace function global.reverse_journal_entry(
  p_workspace_id uuid,p_entry_id uuid,p_reason text,p_idempotency_key uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,global
as $function$
declare
  v_user uuid:=auth.uid();
  v_role text;
  v_original global.journal_entries%rowtype;
  v_existing global.journal_reversals%rowtype;
  v_lines jsonb;
  v_result jsonb;
  v_reversal_id uuid;
begin
  if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
  select role into v_role from global.workspace_members
    where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
  if v_role is null or v_role not in ('owner','admin','accountant') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_entry_id is null or p_idempotency_key is null
     or length(btrim(coalesce(p_reason,''))) not between 5 and 500 then
    return jsonb_build_object('ok',false,'reason','invalid_reversal_request');
  end if;
  select * into v_original from global.journal_entries
    where workspace_id=p_workspace_id and id=p_entry_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','journal_not_found'); end if;
  select * into v_existing from global.journal_reversals
    where workspace_id=p_workspace_id and original_entry_id=p_entry_id;
  if found then return jsonb_build_object('ok',true,'duplicate',true,'reversal_entry_id',v_existing.reversal_entry_id); end if;
  select jsonb_agg(jsonb_build_object(
    'account_code',a.code,
    'debit_minor',l.credit_minor,
    'credit_minor',l.debit_minor,
    'description',left('Reversal: '||coalesce(l.description,v_original.memo),300)
  ) order by l.id)
  into v_lines
  from global.journal_entry_lines l
  join global.accounting_accounts a
    on a.workspace_id=l.workspace_id and a.id=l.account_id
  where l.workspace_id=p_workspace_id and l.journal_entry_id=p_entry_id;
  if coalesce(jsonb_array_length(v_lines),0)<2 then
    return jsonb_build_object('ok',false,'reason','original_journal_lines_missing');
  end if;
  v_result:=public.global_post_journal_entry(
    v_user,p_workspace_id,current_date,v_original.currency_code,
    left('Reversal of '||v_original.memo||': '||btrim(p_reason),500),
    'manual',v_original.id,v_lines,p_idempotency_key
  );
  if coalesce((v_result->>'ok')::boolean,false)=false then
    return jsonb_build_object('ok',false,'reason',coalesce(v_result->>'reason','reversal_post_failed'));
  end if;
  v_reversal_id:=nullif(v_result#>>'{entry,id}','')::uuid;
  if v_reversal_id is null then
    return jsonb_build_object('ok',false,'reason','reversal_entry_id_missing');
  end if;
  insert into global.journal_reversals(workspace_id,original_entry_id,reversal_entry_id,reason,created_by)
  values(p_workspace_id,p_entry_id,v_reversal_id,btrim(p_reason),v_user);
  return jsonb_build_object('ok',true,'duplicate',false,'original_entry_id',p_entry_id,'reversal_entry_id',v_reversal_id);
exception when unique_violation then
  select * into v_existing from global.journal_reversals
    where workspace_id=p_workspace_id and original_entry_id=p_entry_id;
  if found then return jsonb_build_object('ok',true,'duplicate',true,'reversal_entry_id',v_existing.reversal_entry_id); end if;
  return jsonb_build_object('ok',false,'reason','reversal_conflict');
end;
$function$;
revoke all on function global.reverse_journal_entry(uuid,uuid,text,uuid) from public,anon;
grant execute on function global.reverse_journal_entry(uuid,uuid,text,uuid) to authenticated;

commit;
