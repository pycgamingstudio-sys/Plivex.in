-- Stage 2: accounting period close controls and closed-period write protection.
begin;

create table if not exists public.workspace_accounting_periods (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  period_name text not null check (length(btrim(period_name)) between 1 and 80),
  period_start date not null,
  period_end date not null,
  status text not null default 'open' check (status in ('open','closed')),
  close_note text,
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start),
  check ((status='open' and closed_by is null and closed_at is null) or
         (status='closed' and closed_by is not null and closed_at is not null))
);

create unique index if not exists workspace_accounting_periods_start_uidx
  on public.workspace_accounting_periods(workspace_id,period_start);
create index if not exists workspace_accounting_periods_range_idx
  on public.workspace_accounting_periods(workspace_id,period_start,period_end);

alter table public.workspace_accounting_periods enable row level security;
drop policy if exists workspace_accounting_periods_read on public.workspace_accounting_periods;
create policy workspace_accounting_periods_read on public.workspace_accounting_periods
  for select to authenticated
  using (public.has_ws_role(workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]));
drop policy if exists workspace_accounting_periods_manage on public.workspace_accounting_periods;
create policy workspace_accounting_periods_manage on public.workspace_accounting_periods
  for all to authenticated
  using (public.has_ws_role(workspace_id,array['admin'::app_role,'accountant'::app_role]))
  with check (public.has_ws_role(workspace_id,array['admin'::app_role,'accountant'::app_role]));

create or replace function public.main_workspace_create_accounting_period(
  p_workspace_id text,p_period_name text,p_period_start date,p_period_end date
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_period_name is null or length(btrim(p_period_name)) not between 1 and 80
    or p_period_start is null or p_period_end is null or p_period_end<p_period_start then
    return jsonb_build_object('ok',false,'reason','invalid_period');
  end if;
  if exists(select 1 from public.workspace_accounting_periods
    where workspace_id=p_workspace_id and daterange(period_start,period_end,'[]') && daterange(p_period_start,p_period_end,'[]')) then
    return jsonb_build_object('ok',false,'reason','period_overlap');
  end if;
  insert into public.workspace_accounting_periods(workspace_id,period_name,period_start,period_end,created_by)
    values(p_workspace_id,btrim(p_period_name),p_period_start,p_period_end,v_user) returning id into v_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'accounting.period_created','accounting_period',v_id::text,
      jsonb_build_object('period_start',p_period_start,'period_end',p_period_end));
  return jsonb_build_object('ok',true,'period_id',v_id);
exception when unique_violation then
  return jsonb_build_object('ok',false,'reason','period_overlap');
end;
$function$;

create or replace function public.main_workspace_close_accounting_period(
  p_workspace_id text,p_period_id uuid,p_close_note text default null
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();v_period public.workspace_accounting_periods%rowtype;
  v_unreconciled integer;v_draft integer;v_pending integer;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select * into v_period from public.workspace_accounting_periods
    where workspace_id=p_workspace_id and id=p_period_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','period_not_found'); end if;
  if v_period.status='closed' then return jsonb_build_object('ok',true,'already_closed',true); end if;

  select count(*) into v_unreconciled from public.bank_statement_imports
    where workspace_id=p_workspace_id and statement_start<=v_period.period_end
      and statement_end>=v_period.period_start and status<>'reconciled';
  select count(*) into v_draft from public.journal_entries
    where workspace_id=p_workspace_id and entry_date between v_period.period_start and v_period.period_end
      and status='draft';
  select count(*) into v_pending from public.workspace_approval_requests
    where workspace_id=p_workspace_id and status='pending'
      and case when payload->>'effective_date' ~ '^\\d{4}-\\d{2}-\\d{2}
        between v_period.period_start and v_period.period_end;

  if v_unreconciled>0 or v_draft>0 or v_pending>0 then
    return jsonb_build_object('ok',false,'reason','period_has_open_items',
      'unreconciled_statements',v_unreconciled,'draft_journals',v_draft,'pending_approvals',v_pending);
  end if;

  update public.workspace_accounting_periods set status='closed',closed_by=v_user,
    closed_at=now(),close_note=nullif(btrim(p_close_note),''),updated_at=now()
    where id=p_period_id returning * into v_period;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'accounting.period_closed','accounting_period',p_period_id::text,
      jsonb_build_object('period_start',v_period.period_start,'period_end',v_period.period_end,'close_note',v_period.close_note));
  return jsonb_build_object('ok',true,'period_id',p_period_id,'closed_at',v_period.closed_at);
end;
$function$;

create or replace function public.main_workspace_guard_closed_accounting_period()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_workspace text;v_new_date date;v_old_date date;
begin
  v_workspace:=new.workspace_id;
  if tg_table_name='journal_entries' then
    v_new_date:=new.entry_date;
    if tg_op='UPDATE' then v_old_date:=old.entry_date; end if;
  else
    v_new_date:=new.statement_start;
    if tg_op='UPDATE' then v_old_date:=old.statement_start; end if;
  end if;
  if exists(select 1 from public.workspace_accounting_periods p
    where p.workspace_id=v_workspace and p.status='closed'
      and (v_new_date between p.period_start and p.period_end
        or v_old_date between p.period_start and p.period_end)) then
    raise exception using errcode='55000',message='accounting_period_closed';
  end if;
  return new;
end;
$function$;

drop trigger if exists guard_closed_period_journal_entries on public.journal_entries;
create trigger guard_closed_period_journal_entries
  before insert or update on public.journal_entries
  for each row execute function public.main_workspace_guard_closed_accounting_period();

drop trigger if exists guard_closed_period_bank_imports on public.bank_statement_imports;
create trigger guard_closed_period_bank_imports
  before insert or update on public.bank_statement_imports
  for each row execute function public.main_workspace_guard_closed_accounting_period();

revoke all on function public.main_workspace_create_accounting_period(text,text,date,date) from public,anon;
revoke all on function public.main_workspace_close_accounting_period(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_create_accounting_period(text,text,date,date) to authenticated;
grant execute on function public.main_workspace_close_accounting_period(text,uuid,text) to authenticated;

commit;
 then (payload->>'effective_date')::date else v_period.period_start end
        between v_period.period_start and v_period.period_end;

  if v_unreconciled>0 or v_draft>0 or v_pending>0 then
    return jsonb_build_object('ok',false,'reason','period_has_open_items',
      'unreconciled_statements',v_unreconciled,'draft_journals',v_draft,'pending_approvals',v_pending);
  end if;

  update public.workspace_accounting_periods set status='closed',closed_by=v_user,
    closed_at=now(),close_note=nullif(btrim(p_close_note),''),updated_at=now()
    where id=p_period_id returning * into v_period;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'accounting.period_closed','accounting_period',p_period_id::text,
      jsonb_build_object('period_start',v_period.period_start,'period_end',v_period.period_end,'close_note',v_period.close_note));
  return jsonb_build_object('ok',true,'period_id',p_period_id,'closed_at',v_period.closed_at);
end;
$function$;

create or replace function public.main_workspace_guard_closed_accounting_period()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_workspace text;v_date date;
begin
  v_workspace:=coalesce(new.workspace_id,old.workspace_id);
  v_date:=case when tg_table_name='journal_entries' then coalesce(new.entry_date,old.entry_date)
               else coalesce(new.statement_start,old.statement_start) end;
  if exists(select 1 from public.workspace_accounting_periods p
    where p.workspace_id=v_workspace and p.status='closed' and v_date between p.period_start and p.period_end) then
    raise exception using errcode='55000',message='accounting_period_closed';
  end if;
  return coalesce(new,old);
end;
$function$;

drop trigger if exists guard_closed_period_journal_entries on public.journal_entries;
create trigger guard_closed_period_journal_entries
  before insert or update on public.journal_entries
  for each row execute function public.main_workspace_guard_closed_accounting_period();

drop trigger if exists guard_closed_period_bank_imports on public.bank_statement_imports;
create trigger guard_closed_period_bank_imports
  before insert or update on public.bank_statement_imports
  for each row execute function public.main_workspace_guard_closed_accounting_period();

revoke all on function public.main_workspace_create_accounting_period(text,text,date,date) from public,anon;
revoke all on function public.main_workspace_close_accounting_period(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_create_accounting_period(text,text,date,date) to authenticated;
grant execute on function public.main_workspace_close_accounting_period(text,uuid,text) to authenticated;

commit;
