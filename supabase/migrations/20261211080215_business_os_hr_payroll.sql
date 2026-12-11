begin;
alter table public.workspace_settings add column business_os_hr_enabled boolean not null default true;
insert into public.workspace_permission_catalog(permission_key,label,description,default_roles,elevated) values
 ('hr.manage','Manage HR and salary','Manage employment, attendance, leave and payroll',array['admin']::app_role[],true),
 ('hr.rules','Verify payroll rules','Verify effective dates and statutory calculations',array['accountant']::app_role[],true)
on conflict(permission_key) do nothing;
do $$
declare expr text;
begin
 select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint where conrelid='public.workspace_permission_overrides'::regclass and conname='workspace_permission_overrides_permission_key_check';
 alter table public.workspace_permission_overrides drop constraint workspace_permission_overrides_permission_key_check;
 execute 'alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check check ('||expr||' or permission_key in (''hr.manage'',''hr.rules''))';
 select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint where conrelid='public.workspace_approval_policies'::regclass and conname='workspace_approval_policies_action_type_check';
 alter table public.workspace_approval_policies drop constraint workspace_approval_policies_action_type_check;
 execute 'alter table public.workspace_approval_policies add constraint workspace_approval_policies_action_type_check check ('||expr||' or action_type=''payroll.finalize'')';
end; $$;
create function business_access.hr_permission(w text,p text) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and p in ('hr.manage','hr.rules') and exists(select 1 from public.workspace_settings where workspace_id=w and business_os_hr_enabled)
 and public.main_workspace_user_has_permission(w,auth.uid(),p) and public.main_workspace_user_can_access_scope(w,auth.uid(),'workspace','*');
$$;
revoke all on function business_access.hr_permission(text,text) from public,anon,authenticated;
grant execute on function business_access.hr_permission(text,text) to authenticated;
create table public.workspace_hr_employees (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 user_id uuid not null references auth.users(id), name text not null, state_code text not null, unique(workspace_id,user_id), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_employees_recent on public.workspace_hr_employees(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_employees enable row level security;
create policy hr_read on public.workspace_hr_employees for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_members m where m.workspace_id=public.workspace_hr_employees.workspace_id and m.user_id=auth.uid() and m.status='active') and user_id=auth.uid())));
revoke all on public.workspace_hr_employees from public,anon,authenticated;
grant select on public.workspace_hr_employees to authenticated;
create table public.workspace_hr_employment_contracts (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 employee_id uuid not null, starts_on date not null, ends_on date, check(ends_on is null or starts_on<=ends_on), foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_employment_contracts_recent on public.workspace_hr_employment_contracts(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_employment_contracts enable row level security;
create policy hr_read on public.workspace_hr_employment_contracts for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_hr_employees e where e.workspace_id=public.workspace_hr_employment_contracts.workspace_id and e.id=public.workspace_hr_employment_contracts.employee_id and e.user_id=auth.uid() and e.deleted_at is null))));
revoke all on public.workspace_hr_employment_contracts from public,anon,authenticated;
grant select on public.workspace_hr_employment_contracts to authenticated;
create table public.workspace_hr_attendance (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 employee_id uuid not null, checked_in timestamptz not null default now(), checked_out timestamptz, check(checked_out is null or checked_out>=checked_in), foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_attendance_recent on public.workspace_hr_attendance(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_attendance enable row level security;
create policy hr_read on public.workspace_hr_attendance for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_hr_employees e where e.workspace_id=public.workspace_hr_attendance.workspace_id and e.id=public.workspace_hr_attendance.employee_id and e.user_id=auth.uid() and e.deleted_at is null))));
revoke all on public.workspace_hr_attendance from public,anon,authenticated;
grant select on public.workspace_hr_attendance to authenticated;
create table public.workspace_hr_leave_types (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 name text not null, unique(workspace_id,name), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_leave_types_recent on public.workspace_hr_leave_types(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_leave_types enable row level security;
create policy hr_read on public.workspace_hr_leave_types for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_members m where m.workspace_id=public.workspace_hr_leave_types.workspace_id and m.user_id=auth.uid() and m.status='active'))));
revoke all on public.workspace_hr_leave_types from public,anon,authenticated;
grant select on public.workspace_hr_leave_types to authenticated;
create table public.workspace_hr_leave_requests (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 employee_id uuid not null, leave_type_id uuid not null, starts_on date not null, ends_on date not null, status text not null default 'requested' check(status in ('requested','approved','rejected')), check(ends_on>=starts_on), foreign key(workspace_id,leave_type_id) references public.workspace_hr_leave_types(workspace_id,id), foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_leave_requests_recent on public.workspace_hr_leave_requests(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_leave_requests enable row level security;
create policy hr_read on public.workspace_hr_leave_requests for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_hr_employees e where e.workspace_id=public.workspace_hr_leave_requests.workspace_id and e.id=public.workspace_hr_leave_requests.employee_id and e.user_id=auth.uid() and e.deleted_at is null))));
revoke all on public.workspace_hr_leave_requests from public,anon,authenticated;
grant select on public.workspace_hr_leave_requests to authenticated;
create table public.workspace_hr_holidays (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 day date not null, name text not null, unique(workspace_id,day), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_holidays_recent on public.workspace_hr_holidays(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_holidays enable row level security;
create policy hr_read on public.workspace_hr_holidays for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_members m where m.workspace_id=public.workspace_hr_holidays.workspace_id and m.user_id=auth.uid() and m.status='active'))));
revoke all on public.workspace_hr_holidays from public,anon,authenticated;
grant select on public.workspace_hr_holidays to authenticated;
create table public.workspace_hr_salary_structures (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 employee_id uuid not null, effective_from date not null, monthly_gross numeric(16,2) not null check(monthly_gross>0), pf_base numeric(16,2) not null check(pf_base>=0 and pf_base<=monthly_gross), esi_base numeric(16,2) not null check(esi_base>=0 and esi_base<=monthly_gross), unique(workspace_id,employee_id,effective_from), foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_salary_structures_recent on public.workspace_hr_salary_structures(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_salary_structures enable row level security;
create policy hr_read on public.workspace_hr_salary_structures for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_hr_employees e where e.workspace_id=public.workspace_hr_salary_structures.workspace_id and e.id=public.workspace_hr_salary_structures.employee_id and e.user_id=auth.uid() and e.deleted_at is null))));
revoke all on public.workspace_hr_salary_structures from public,anon,authenticated;
grant select on public.workspace_hr_salary_structures to authenticated;
create table public.workspace_hr_rules (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 kind text not null check(kind in ('PF','ESI','PT','TDS')), assessment_employee uuid, foreign key(workspace_id,assessment_employee) references public.workspace_hr_employees(workspace_id,id), check((kind='TDS')=(assessment_employee is not null)), state_code text not null, starts_on date not null, ends_on date not null, employee_rate numeric(10,6) not null check(employee_rate between 0 and 1), employer_rate numeric(10,6) not null check(employer_rate between 0 and 1), fixed_amount numeric(16,2) not null check(fixed_amount>=0), wage_floor numeric(16,2) not null check(wage_floor>=0), wage_limit numeric(16,2) check(wage_limit>=wage_floor), base_cap numeric(16,2) check(base_cap>=0), evidence text not null, verified_by uuid references auth.users(id), verified_at timestamptz, check(ends_on>=starts_on), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_rules_recent on public.workspace_hr_rules(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_rules enable row level security;
create policy hr_read on public.workspace_hr_rules for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or business_access.hr_permission(workspace_id,'hr.rules')));
revoke all on public.workspace_hr_rules from public,anon,authenticated;
grant select on public.workspace_hr_rules to authenticated;
create table public.workspace_hr_payroll_runs (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 period date not null, status text not null default 'draft' check(status in ('draft','review','awaiting_approval','finalized')), approval_id uuid unique references public.workspace_approval_requests(id), journal_id uuid references public.journal_entries(id), expense_account uuid, wages_account uuid, statutory_account uuid, unique(workspace_id,period), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_payroll_runs_recent on public.workspace_hr_payroll_runs(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_payroll_runs enable row level security;
create policy hr_read on public.workspace_hr_payroll_runs for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage')));
revoke all on public.workspace_hr_payroll_runs from public,anon,authenticated;
grant select on public.workspace_hr_payroll_runs to authenticated;
create table public.workspace_hr_payroll_adjustments (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 employee_id uuid not null, run_id uuid not null, amount numeric(16,2) not null, reason text not null, foreign key(workspace_id,run_id) references public.workspace_hr_payroll_runs(workspace_id,id), foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_payroll_adjustments_recent on public.workspace_hr_payroll_adjustments(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_payroll_adjustments enable row level security;
create policy hr_read on public.workspace_hr_payroll_adjustments for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (exists(select 1 from public.workspace_hr_employees e where e.workspace_id=public.workspace_hr_payroll_adjustments.workspace_id and e.id=public.workspace_hr_payroll_adjustments.employee_id and e.user_id=auth.uid() and e.deleted_at is null))));
revoke all on public.workspace_hr_payroll_adjustments from public,anon,authenticated;
grant select on public.workspace_hr_payroll_adjustments to authenticated;
create table public.workspace_hr_payslips (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 employee_id uuid not null, run_id uuid not null, gross numeric(16,2) not null, deductions numeric(16,2) not null, employer_cost numeric(16,2) not null, net numeric(16,2) not null, breakdown jsonb not null, published_at timestamptz, unique(workspace_id,run_id,employee_id), foreign key(workspace_id,run_id) references public.workspace_hr_payroll_runs(workspace_id,id), foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id), created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz, unique(workspace_id,id));
create index hr_payslips_recent on public.workspace_hr_payslips(workspace_id,updated_at desc) where deleted_at is null;
alter table public.workspace_hr_payslips enable row level security;
create policy hr_read on public.workspace_hr_payslips for select to authenticated using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or (published_at is not null and exists(select 1 from public.workspace_hr_employees e where e.workspace_id=public.workspace_hr_payslips.workspace_id and e.id=public.workspace_hr_payslips.employee_id and e.user_id=auth.uid() and e.deleted_at is null))));
revoke all on public.workspace_hr_payslips from public,anon,authenticated;
grant select on public.workspace_hr_payslips to authenticated;
create unique index hr_one_open_attendance on public.workspace_hr_attendance(workspace_id,employee_id) where checked_out is null and deleted_at is null;
create function public.main_workspace_hr_command(w text,cmd text,k uuid,v jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); cc text;curr text; self_id uuid; emp uuid; rid uuid; rc public.workspace_hr_payroll_runs%rowtype;
 x record; rule public.workspace_hr_rules%rowtype; v_kind text; gross numeric; adjustments numeric; basis numeric; ed numeric; er numeric; net numeric; deductions numeric; employer numeric; parts jsonb; line_count int;
 last_day date; proof jsonb; result jsonb; old jsonb; fingerprint text; approval public.workspace_approval_requests%rowtype; journal jsonb; lines jsonb;
begin
 if actor is null or not exists(select 1 from public.workspace_members where workspace_id=w and user_id=actor and status='active') then raise exception using errcode='42501',message='hr_access_denied'; end if;
 select country_code,currency_code into strict cc,curr from public.workspace_settings where workspace_id=w and business_os_hr_enabled;
 if cmd='verify_rule' then
  if not business_access.hr_permission(w,'hr.rules') or not public.has_ws_role(w,array['accountant'::app_role]) then raise exception using errcode='42501',message='accountant_required'; end if;
 elsif cmd not in ('check_in','check_out','leave') and not business_access.hr_permission(w,'hr.manage') then raise exception using errcode='42501',message='hr_access_denied'; end if;
 if k is null or jsonb_typeof(v) is distinct from 'object' then raise exception 'invalid_hr_command'; end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':hr',0));
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(cmd,v)::text,'UTF8')),'hex');
 select metadata into old from public.workspace_audit_events where workspace_id=w and actor_id=actor and correlation_id=k and entity_type='hr_command';
 if found then
  if old->>'hash' is distinct from fingerprint then raise exception 'retry_payload_changed'; end if;
  return jsonb_build_object('ok',true,'id',old->>'id');
 end if;
 select id into self_id from public.workspace_hr_employees where workspace_id=w and user_id=actor and deleted_at is null;
 emp:=(v->>'employee')::uuid;rid:=(v->>'run')::uuid;
 if emp is not null and not exists(select 1 from public.workspace_hr_employees where workspace_id=w and id=emp and deleted_at is null) then raise exception 'employee_unavailable'; end if;
 if rid is not null then
  select * into strict rc from public.workspace_hr_payroll_runs where workspace_id=w and id=rid and deleted_at is null for update;
  if rc.status='finalized' then raise exception 'payroll_locked'; end if;
 end if;
 result:=jsonb_build_object('ok',true,'id',k);
 case cmd
 when 'employee' then
  if not exists(select 1 from public.workspace_members where workspace_id=w and user_id=(v->>'user')::uuid and status='active') then raise exception 'active_member_required'; end if;
  insert into public.workspace_hr_employees(id,workspace_id,country_code,user_id,name,state_code,created_by) values(k,w,cc,(v->>'user')::uuid,v->>'name',upper(v->>'state'),actor);
 when 'contract' then
  if exists(select 1 from public.workspace_hr_employment_contracts where workspace_id=w and employee_id=emp and deleted_at is null
   and daterange(starts_on,ends_on,'[]') && daterange((v->>'from')::date,(v->>'to')::date,'[]')) then raise exception 'overlapping_contract'; end if;
  insert into public.workspace_hr_employment_contracts(id,workspace_id,country_code,employee_id,starts_on,ends_on,created_by) values(k,w,cc,emp,(v->>'from')::date,(v->>'to')::date,actor);
 when 'salary' then
  insert into public.workspace_hr_salary_structures(id,workspace_id,country_code,employee_id,effective_from,monthly_gross,pf_base,esi_base,created_by)
  values(k,w,cc,emp,(v->>'from')::date,(v->>'gross')::numeric,(v->>'pf_base')::numeric,(v->>'esi_base')::numeric,actor);
 when 'check_in' then
  insert into public.workspace_hr_attendance(id,workspace_id,country_code,employee_id,created_by) values(k,w,cc,self_id,actor);
 when 'check_out' then
  update public.workspace_hr_attendance set checked_out=now(),updated_at=now() where workspace_id=w and employee_id=self_id and checked_out is null and deleted_at is null;
  if not found then raise exception 'no_open_attendance'; end if;
 when 'leave_type' then insert into public.workspace_hr_leave_types(id,workspace_id,country_code,name,created_by) values(k,w,cc,v->>'name',actor);
 when 'holiday' then insert into public.workspace_hr_holidays(id,workspace_id,country_code,day,name,created_by) values(k,w,cc,(v->>'day')::date,v->>'name',actor);
 when 'leave' then
  insert into public.workspace_hr_leave_requests(id,workspace_id,country_code,employee_id,leave_type_id,starts_on,ends_on,created_by)
  values(k,w,cc,self_id,(v->>'type')::uuid,(v->>'from')::date,(v->>'to')::date,actor);
 when 'decide_leave' then
  update public.workspace_hr_leave_requests set status=v->>'status',updated_at=now() where workspace_id=w and id=(v->>'id')::uuid and status='requested'
   and employee_id is distinct from self_id and v->>'status' in ('approved','rejected');
  if not found then raise exception 'leave_decision_unavailable'; end if;
 when 'rule' then
  insert into public.workspace_hr_rules(id,workspace_id,country_code,kind,assessment_employee,state_code,starts_on,ends_on,employee_rate,employer_rate,fixed_amount,wage_floor,wage_limit,base_cap,evidence,created_by)
  values(k,w,cc,v->>'kind',emp,upper(v->>'state'),(v->>'from')::date,(v->>'to')::date,(v->>'employee_rate')::numeric,(v->>'employer_rate')::numeric,(v->>'fixed')::numeric,
   (v->>'floor')::numeric,(v->>'limit')::numeric,(v->>'cap')::numeric,v->>'evidence',actor);
 when 'verify_rule' then
  if cc<>'IN' then raise exception 'country_rules_inactive'; end if;
  update public.workspace_hr_rules set verified_by=actor,verified_at=now(),updated_at=now() where workspace_id=w and id=(v->>'id')::uuid and created_by<>actor
   and verified_by is null and length(btrim(evidence))>=8;
  if not found then raise exception 'independent_rule_review_required'; end if;
 when 'run' then
  if cc<>'IN' or extract(day from (v->>'period')::date)<>1 then raise exception 'india_monthly_period_required'; end if;
  insert into public.workspace_hr_payroll_runs(id,workspace_id,country_code,period,expense_account,wages_account,statutory_account,created_by)
  values(k,w,cc,(v->>'period')::date,(v->>'expense_account')::uuid,(v->>'wages_account')::uuid,(v->>'statutory_account')::uuid,actor);
 when 'adjust' then
  if rc.status<>'draft' then raise exception 'draft_required'; end if;
  insert into public.workspace_hr_payroll_adjustments(id,workspace_id,country_code,employee_id,run_id,amount,reason,created_by)
  values(k,w,cc,emp,rid,(v->>'amount')::numeric,v->>'reason',actor);
 when 'calculate' then
  if rc.status is distinct from 'draft' or cc<>'IN' then raise exception 'india_draft_required'; end if;
  last_day:=(rc.period+interval '1 month - 1 day')::date;line_count:=0;
  for x in select e.id,e.state_code,contract.starts_on,contract.ends_on from public.workspace_hr_employees e
    join public.workspace_hr_employment_contracts contract on contract.workspace_id=w and contract.employee_id=e.id and contract.deleted_at is null
    where e.workspace_id=w and e.deleted_at is null and contract.starts_on<=last_day and (contract.ends_on is null or contract.ends_on>=rc.period)
    order by e.id loop
   if x.starts_on>rc.period or x.ends_on<last_day then raise exception 'partial_period_requires_accountant_review'; end if;
   select jsonb_build_object('id',id,'gross',monthly_gross,'pf',pf_base,'esi',esi_base) into strict parts from public.workspace_hr_salary_structures
     where workspace_id=w and employee_id=x.id and deleted_at is null and effective_from<=rc.period order by effective_from desc limit 1;
   if exists(select 1 from public.workspace_hr_salary_structures where workspace_id=w and employee_id=x.id and effective_from>rc.period and effective_from<=last_day and deleted_at is null)
    then raise exception 'mid_period_salary_change_requires_review'; end if;
   select coalesce(sum(amount),0) into adjustments from public.workspace_hr_payroll_adjustments where workspace_id=w and run_id=rid and employee_id=x.id and deleted_at is null;
   gross:=(parts->>'gross')::numeric+adjustments;deductions:=0;employer:=0;parts:=parts||jsonb_build_object('adjustments',adjustments);
   foreach v_kind in array array['PF','ESI','PT','TDS'] loop
    select r.* into strict rule from public.workspace_hr_rules r where r.workspace_id=w and r.country_code=cc and r.kind=v_kind
     and (v_kind<>'TDS' or r.assessment_employee=x.id) and r.state_code=case when v_kind='PT' then x.state_code else '*' end and r.verified_by is not null and r.deleted_at is null
     and r.starts_on<=rc.period and r.ends_on>=last_day and gross>=r.wage_floor and (r.wage_limit is null or gross<r.wage_limit);
    basis:=case v_kind when 'PF' then (parts->>'pf')::numeric when 'ESI' then (parts->>'esi')::numeric else gross end;
    if rule.base_cap is not null then basis:=least(rule.base_cap,basis); end if;
    ed:=round(basis*rule.employee_rate+rule.fixed_amount,2);er:=round(basis*rule.employer_rate,2);
    deductions:=deductions+ed;employer:=employer+er;
    parts:=parts||jsonb_build_object(v_kind,jsonb_build_object('rule',rule.id,'basis',basis,'employee',ed,'employer',er));
   end loop;
   net:=gross-deductions;if net<0 then raise exception 'negative_net_pay'; end if;
   insert into public.workspace_hr_payslips(workspace_id,country_code,employee_id,run_id,gross,deductions,employer_cost,net,breakdown,created_by)
    values(w,cc,x.id,rid,gross,deductions,employer,net,parts,actor);
   line_count:=line_count+1;
  end loop;
  if line_count=0 then raise exception 'no_eligible_employees'; end if;
  update public.workspace_hr_payroll_runs set status='review',updated_at=now() where id=rid;
 when 'request','finalize' then
  select jsonb_build_object('period',rc.period,'run',rid,'gross',sum(p.gross),'net',sum(p.net),'employer',sum(p.employer_cost),'deductions',sum(p.deductions),
   'slip_hash',encode(sha256(convert_to(jsonb_agg(jsonb_build_array(p.id,p.gross,p.net,p.breakdown) order by p.id)::text,'UTF8')),'hex'),
   'expense',rc.expense_account,'wages',rc.wages_account,'statutory',rc.statutory_account) into proof from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=rid;
  if cmd='request' then
   if rc.status is distinct from 'review' then raise exception 'review_required'; end if;
   insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,escalation_after_hours,escalation_role,prevent_self_approval,created_by,updated_by)
   values(w,'payroll.finalize',true,0,curr,array['admin'::app_role],24,'admin',true,actor,actor) on conflict(workspace_id,action_type) do nothing;
   result:=public.main_workspace_request_approval_v2(w,actor,'payroll.finalize','payroll',rid::text,0,curr,jsonb_build_object('run',rid,'hash',encode(sha256(convert_to(proof::text,'UTF8')),'hex')),'{"document_type":"payroll"}');
   if result->>'ok' is distinct from 'true' then raise exception 'approval_required'; end if;
   update public.workspace_hr_payroll_runs set status='awaiting_approval',approval_id=(result->>'request_id')::uuid,updated_at=now() where id=rid;
  else
   if rc.status is distinct from 'awaiting_approval' then raise exception 'approval_required'; end if;
   select * into strict approval from public.workspace_approval_requests where workspace_id=w and id=rc.approval_id and requested_by=actor and action_type='payroll.finalize'
    and entity_id=rid::text and status='approved' and consumed_at is null and expires_at>now() and stale_at is null for update;
   if approval.approval_snapshot is distinct from jsonb_build_object('run',rid,'hash',encode(sha256(convert_to(proof::text,'UTF8')),'hex')) then raise exception 'payroll_snapshot_changed'; end if;
   if not exists(select 1 from public.accounting_accounts where workspace_id=w and id=rc.expense_account and account_type='expense' and is_active)
    or (select count(*) from public.accounting_accounts where workspace_id=w and id in (rc.wages_account,rc.statutory_account) and account_type='liability' and is_active)<>2
    then raise exception 'payroll_chart_accounts_required'; end if;
   select jsonb_agg(jsonb_build_object('account_id',account,'debit',dr,'credit',cr)) into lines from (values
    (rc.expense_account,(proof->>'gross')::numeric+(proof->>'employer')::numeric,0::numeric),(rc.wages_account,0,(proof->>'net')::numeric),
    (rc.statutory_account,0,(proof->>'deductions')::numeric+(proof->>'employer')::numeric)) z(account,dr,cr) where dr+cr>0;
   journal:=public.main_workspace_create_journal_entry(w,(rc.period+interval '1 month - 1 day')::date,'Payroll '||rc.period,curr,lines,rid);
   if journal->>'ok' is distinct from 'true' then raise exception 'journal_failed: %',journal->>'reason'; end if;
   result:=public.main_workspace_post_journal_entry(w,(journal->>'entry_id')::uuid);
   if result->>'ok' is distinct from 'true' then raise exception 'journal_post_failed: %',result->>'reason'; end if;
   update public.workspace_approval_requests set consumed_at=now(),consumed_by=actor where id=approval.id;
   update public.workspace_hr_payslips set published_at=now(),updated_at=now() where workspace_id=w and run_id=rid;
   update public.workspace_hr_payroll_runs set status='finalized',journal_id=(journal->>'entry_id')::uuid,updated_at=now() where id=rid;
   if not exists(select 1 from public.journal_entries where workspace_id=w and id=(journal->>'entry_id')::uuid and status='posted') then raise exception 'posting_verification_failed'; end if;
  end if;
 else raise exception 'unknown_hr_command';
 end case;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.'||cmd,'hr_command',coalesce(rid::text,k::text),k,jsonb_build_object('hash',fingerprint,'id',k));
 return result;
end; $$;
revoke all on function public.main_workspace_hr_command(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_command(text,text,uuid,jsonb) to authenticated;

create function business_access.guard_final_payroll() returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare parent_id uuid;
begin
 if tg_table_name='workspace_hr_payroll_runs' then
  if old.status='finalized' then raise exception 'finalized_payroll_is_immutable'; end if;
 else
  parent_id:=case when tg_op='INSERT' then new.run_id else old.run_id end;
  if exists(select 1 from public.workspace_hr_payroll_runs where id=parent_id and status='finalized')
    or (tg_op='UPDATE' and new.run_id is distinct from old.run_id) then raise exception 'finalized_payroll_is_immutable'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end; $$;
revoke all on function business_access.guard_final_payroll() from public,anon,authenticated;
create trigger hr_locked_run before update or delete on public.workspace_hr_payroll_runs for each row execute function business_access.guard_final_payroll();
create trigger hr_locked_payslip before insert or update or delete on public.workspace_hr_payslips for each row execute function business_access.guard_final_payroll();
create trigger hr_locked_adjustment before insert or update or delete on public.workspace_hr_payroll_adjustments for each row execute function business_access.guard_final_payroll();
commit;
