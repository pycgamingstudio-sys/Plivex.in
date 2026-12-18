begin;

-- Stage 2 used CREATE TABLE IF NOT EXISTS with period_name after the earlier
-- accounting-period table had already been created without that column.
alter table public.workspace_accounting_periods
  add column if not exists period_name text;

update public.workspace_accounting_periods
set period_name=to_char(period_start,'YYYY-MM')
where period_name is null or length(btrim(period_name))=0;

create or replace function public.main_workspace_set_accounting_period_name()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
begin
  if new.period_start is null then
    raise exception using errcode='23502',message='accounting_period_start_required';
  end if;
  if new.period_name is null or length(btrim(new.period_name))=0 then
    new.period_name:=to_char(new.period_start,'YYYY-MM');
  else
    new.period_name:=left(btrim(new.period_name),80);
  end if;
  return new;
end;
$function$;

revoke all on function public.main_workspace_set_accounting_period_name() from public,anon,authenticated;
drop trigger if exists workspace_accounting_period_name_guard on public.workspace_accounting_periods;
create trigger workspace_accounting_period_name_guard
before insert or update of period_start,period_name on public.workspace_accounting_periods
for each row execute function public.main_workspace_set_accounting_period_name();

alter table public.workspace_accounting_periods
  alter column period_name set not null;
alter table public.workspace_accounting_periods
  drop constraint if exists workspace_accounting_periods_period_name_check;
alter table public.workspace_accounting_periods
  add constraint workspace_accounting_periods_period_name_check
  check(length(btrim(period_name)) between 1 and 80);

create or replace function public.main_workspace_list_accounting_periods(p_workspace_id text)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare v_rows jsonb;
begin
 if auth.uid() is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',id,'period_name',period_name,'period_start',period_start,'period_end',period_end,'status',status,
  'posted_entry_count',posted_entry_count,'debit_total',debit_total,
  'credit_total',credit_total,'close_notes',close_notes,'closed_at',closed_at,
  'reopened_at',reopened_at
 ) order by period_start desc),'[]'::jsonb)
 into v_rows from public.workspace_accounting_periods where workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'periods',v_rows);
end;
$function$;

revoke all on function public.main_workspace_list_accounting_periods(text) from public,anon;
grant execute on function public.main_workspace_list_accounting_periods(text) to authenticated;

commit;
