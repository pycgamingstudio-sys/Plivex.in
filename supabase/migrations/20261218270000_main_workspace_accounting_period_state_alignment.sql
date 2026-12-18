begin;

alter table public.workspace_accounting_periods
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists close_note text;

update public.workspace_accounting_periods
set created_by=coalesce(created_by,closed_by,reopened_by),
    close_note=coalesce(close_note,close_notes)
where created_by is null or close_note is null;

alter table public.workspace_accounting_periods
  alter column status set default 'open';

alter table public.workspace_accounting_periods
  drop constraint if exists workspace_accounting_periods_status_check;
alter table public.workspace_accounting_periods
  add constraint workspace_accounting_periods_status_check
  check(status in ('open','closed','reopened'));

alter table public.workspace_accounting_periods
  drop constraint if exists workspace_accounting_periods_check;
alter table public.workspace_accounting_periods
  add constraint workspace_accounting_periods_state_check
  check(
    (status='open' and closed_by is null and closed_at is null)
    or (status='closed' and closed_by is not null and closed_at is not null)
    or (status='reopened' and reopened_by is not null and reopened_at is not null)
  );

create or replace function public.main_workspace_sync_accounting_period_notes()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
begin
  if new.close_note is not null then
    new.close_note:=left(btrim(new.close_note),1000);
    new.close_notes:=new.close_note;
  elsif new.close_notes is not null then
    new.close_notes:=left(btrim(new.close_notes),1000);
    new.close_note:=new.close_notes;
  end if;
  return new;
end;
$function$;
revoke all on function public.main_workspace_sync_accounting_period_notes() from public,anon,authenticated;
drop trigger if exists workspace_accounting_period_notes_guard on public.workspace_accounting_periods;
create trigger workspace_accounting_period_notes_guard
before insert or update of close_note,close_notes on public.workspace_accounting_periods
for each row execute function public.main_workspace_sync_accounting_period_notes();

create or replace function public.audit_accounting_period_change()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare v_actor uuid;v_action text;
begin
 if tg_op='INSERT' then return new; end if;
 if old.status is not distinct from new.status then return new; end if;
 v_actor:=case when new.status='reopened' then new.reopened_by else new.closed_by end;
 if v_actor is null then raise exception using errcode='23502',message='Accounting period audit actor required';end if;
 v_action:=case when new.status='reopened' then 'accounting.period.reopened' else 'accounting.period.closed' end;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(new.workspace_id,v_actor,v_action,'accounting_period',new.id::text,
  jsonb_build_object('period_name',new.period_name,'period_start',new.period_start,'period_end',new.period_end,
   'status',new.status,'posted_entry_count',new.posted_entry_count,'debit_total',new.debit_total,'credit_total',new.credit_total));
 return new;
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
 if not found then return jsonb_build_object('ok',false,'reason','period_not_found');end if;
 if v_period.status='closed' then return jsonb_build_object('ok',true,'already_closed',true);end if;

 select count(*) into v_unreconciled from public.bank_statement_imports
  where workspace_id=p_workspace_id
   and (statement_start is null or statement_end is null
    or (statement_start<=v_period.period_end and statement_end>=v_period.period_start))
   and coalesce(status,'')<>'reconciled';
 select count(*) into v_draft from public.journal_entries
  where workspace_id=p_workspace_id and entry_date between v_period.period_start and v_period.period_end and status='draft';
 select count(*) into v_pending from public.workspace_approval_requests
  where workspace_id=p_workspace_id and status='pending'
   and case when (payload->>'effective_date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    then (payload->>'effective_date')::date else v_period.period_start end
    between v_period.period_start and v_period.period_end;

 if v_unreconciled>0 or v_draft>0 or v_pending>0 then
  return jsonb_build_object('ok',false,'reason','period_has_open_items',
   'unreconciled_statements',v_unreconciled,'draft_journals',v_draft,'pending_approvals',v_pending);
 end if;

 update public.workspace_accounting_periods set status='closed',closed_by=v_user,
  closed_at=now(),close_note=nullif(btrim(p_close_note),''),updated_at=now()
  where id=p_period_id returning * into v_period;
 return jsonb_build_object('ok',true,'period_id',p_period_id,'closed_at',v_period.closed_at,
  'period_name',v_period.period_name,'status',v_period.status);
end;
$function$;

revoke all on function public.main_workspace_close_accounting_period(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_close_accounting_period(text,uuid,text) to authenticated;

commit;
