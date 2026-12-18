begin;

-- UAE payroll uses the existing approval, payslip and accounting ledger contract,
-- but keeps UAE employee/pay-item/pension rules separate from India's PF/ESI/PT/TDS rules.
create function public.main_workspace_hr_uae_payroll_run_create(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $uae_run_create$
declare actor uuid:=auth.uid(); cc text; period_start date:=(v->>'period')::date;
  expense_id uuid:=(v->>'expense_account')::uuid; wages_id uuid:=(v->>'wages_account')::uuid;
  statutory_id uuid:=(v->>'statutory_account')::uuid; existing public.workspace_hr_payroll_runs%rowtype;
begin
 if actor is null or not exists(select 1 from public.workspace_members where workspace_id=w and user_id=actor and status='active')
   or not business_access.hr_permission(w,'hr.manage') then
  raise exception using errcode='42501',message='hr_access_denied';
 end if;
 select country_code into strict cc from public.workspace_settings where workspace_id=w and business_os_hr_enabled;
 if cc<>'AE' then raise exception 'uae_workspace_required'; end if;
 if k is null or period_start is null or extract(day from period_start)<>1 then raise exception 'payroll_period_must_start_on_first_day'; end if;
 if expense_id is null or wages_id is null or statutory_id is null
   or expense_id=wages_id or expense_id=statutory_id or wages_id=statutory_id then
  raise exception 'distinct_payroll_accounts_required';
 end if;
 if not exists(select 1 from public.accounting_accounts where workspace_id=w and id=expense_id and account_type='expense' and is_active)
   or (select count(*) from public.accounting_accounts where workspace_id=w and id in (wages_id,statutory_id) and account_type='liability' and is_active)<>2 then
  raise exception 'payroll_chart_accounts_required';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':uae_payroll',0));
 select * into existing from public.workspace_hr_payroll_runs where id=k;
 if found then
  if existing.workspace_id<>w or existing.country_code<>'AE' or existing.period<>period_start
    or existing.expense_account<>expense_id or existing.wages_account<>wages_id or existing.statutory_account<>statutory_id then
   raise exception 'payroll_run_idempotency_conflict';
  end if;
  return jsonb_build_object('ok',true,'run_id',k,'status',existing.status,'replayed',true);
 end if;
 insert into public.workspace_hr_payroll_runs(id,workspace_id,country_code,period,expense_account,wages_account,statutory_account,created_by)
 values(k,w,'AE',period_start,expense_id,wages_id,statutory_id,actor);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.uae.payroll.run.create','hr_payroll_run',k::text,k,jsonb_build_object('period',period_start));
 return jsonb_build_object('ok',true,'run_id',k,'status','draft','replayed',false);
end; $uae_run_create$;
revoke all on function public.main_workspace_hr_uae_payroll_run_create(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_payroll_run_create(text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_uae_payroll_calculate(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $uae_payroll_calculate$
declare actor uuid:=auth.uid(); rid uuid:=(v->>'run')::uuid;
  run_row public.workspace_hr_payroll_runs%rowtype; employee record; pension jsonb;
  period_end date; additions numeric(16,2); item_deductions numeric(16,2);
  gross numeric(16,2); deductions numeric(16,2); employer numeric(16,2); net numeric(16,2);
  employee_pension numeric(16,2); employer_pension numeric(16,2); line_count integer:=0;
  fingerprint text; prior jsonb;
begin
 if actor is null or not exists(select 1 from public.workspace_members where workspace_id=w and user_id=actor and status='active')
   or not business_access.hr_permission(w,'hr.manage') then
  raise exception using errcode='42501',message='hr_access_denied';
 end if;
 if k is null or rid is null then raise exception 'payroll_run_and_idempotency_key_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':uae_payroll',0));
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(rid,v)::text,'UTF8')),'hex');
 select metadata into prior from public.workspace_audit_events
  where workspace_id=w and actor_id=actor and correlation_id=k and entity_type='hr_uae_payroll_calculation';
 if found then
  if prior->>'hash' is distinct from fingerprint then raise exception 'retry_payload_changed'; end if;
  return jsonb_build_object('ok',true,'run_id',rid,'status','review','replayed',true);
 end if;
 select * into strict run_row from public.workspace_hr_payroll_runs
  where workspace_id=w and id=rid and country_code='AE' and deleted_at is null for update;
 if run_row.status<>'draft' then raise exception 'draft_payroll_run_required'; end if;
 period_end:=(run_row.period+interval '1 month - 1 day')::date;

 -- Do not silently omit a live UAE employee who lacks a UAE payroll profile.
 if exists(
  select 1 from public.workspace_hr_employees e
  where e.workspace_id=w and e.country_code='AE' and e.deleted_at is null
   and coalesce(e.employment_status,'active')<>'terminated'
   and coalesce(e.hire_date,run_row.period)<=period_end
   and (e.termination_date is null or e.termination_date>=run_row.period)
   and not exists(select 1 from public.workspace_hr_uae_profiles p where p.workspace_id=w and p.employee_id=e.id)
 ) then raise exception 'uae_employee_profile_required'; end if;

 for employee in
  select e.id,e.name,p.employee_code,p.worker_category,p.hire_date,p.termination_date,
   p.basic_salary,p.housing_allowance,p.transport_allowance,p.other_fixed_allowances
  from public.workspace_hr_employees e
  join public.workspace_hr_uae_profiles p on p.workspace_id=e.workspace_id and p.employee_id=e.id
  where e.workspace_id=w and e.country_code='AE' and e.deleted_at is null
   and coalesce(e.employment_status,'active')<>'terminated'
   and p.hire_date<=period_end and (p.termination_date is null or p.termination_date>=run_row.period)
  order by e.id
 loop
  if employee.hire_date>run_row.period or (employee.termination_date is not null and employee.termination_date<period_end) then
   raise exception 'partial_period_employment_requires_review';
  end if;
  if not exists(select 1 from public.workspace_hr_employment_contracts c
    where c.workspace_id=w and c.employee_id=employee.id and c.deleted_at is null
     and c.starts_on<=run_row.period and (c.ends_on is null or c.ends_on>=period_end)) then
   raise exception 'full_period_employment_contract_required';
  end if;

  select coalesce(sum(amount),0) into additions from public.workspace_hr_uae_pay_items
   where workspace_id=w and employee_id=employee.id and item_type in ('earning','overtime')
    and effective_from<=period_end and (effective_to is null or effective_to>=run_row.period);
  select coalesce(sum(amount),0) into item_deductions from public.workspace_hr_uae_pay_items
   where workspace_id=w and employee_id=employee.id and item_type in ('deduction','advance_repayment')
    and effective_from<=period_end and (effective_to is null or effective_to>=run_row.period);

  gross:=round(employee.basic_salary+employee.housing_allowance+employee.transport_allowance+employee.other_fixed_allowances+additions,2);
  employee_pension:=0; employer_pension:=0;
  if employee.worker_category in ('uae_national','gcc_national') then
   pension:=public.main_workspace_hr_uae_pension_preview(w,employee.id,run_row.period);
   if pension->>'status'<>'preview' then
    raise exception 'verified_pension_rule_required_for_employee %: %',employee.employee_code,pension->>'status';
   end if;
   employee_pension:=coalesce((pension->>'employee_contribution')::numeric,0);
   employer_pension:=coalesce((pension->>'employer_contribution')::numeric,0);
  elsif employee.worker_category<>'expatriate' then
   raise exception 'unsupported_uae_worker_category';
  end if;
  deductions:=round(item_deductions+employee_pension,2);
  employer:=round(employer_pension,2);
  net:=round(gross-deductions,2);
  if net<0 then raise exception 'negative_net_pay'; end if;
  insert into public.workspace_hr_payslips(workspace_id,country_code,employee_id,run_id,gross,deductions,employer_cost,net,breakdown,created_by)
  values(w,'AE',employee.id,rid,gross,deductions,employer,net,
   jsonb_build_object(
    'period',run_row.period,'employee_code',employee.employee_code,'basic_salary',employee.basic_salary,
    'fixed_allowances',employee.housing_allowance+employee.transport_allowance+employee.other_fixed_allowances,
    'variable_earnings',additions,'other_deductions',item_deductions,
    'employee_pension',employee_pension,'employer_pension',employer_pension,
    'attendance_adjustments','not_applied','leave_adjustments','not_applied',
    'statutory_status',case when employee.worker_category='expatriate' then 'no_pension_contribution' else 'verified_pension_preview_applied' end
   ),actor);
  line_count:=line_count+1;
 end loop;
 if line_count=0 then raise exception 'no_eligible_uae_employees'; end if;
 update public.workspace_hr_payroll_runs set status='review',updated_at=now() where workspace_id=w and id=rid;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.uae.payroll.calculate','hr_uae_payroll_calculation',rid::text,k,
  jsonb_build_object('hash',fingerprint,'id',k,'run_id',rid,'employee_count',line_count));
 return jsonb_build_object('ok',true,'run_id',rid,'status','review','employee_count',line_count,'replayed',false);
end; $uae_payroll_calculate$;
revoke all on function public.main_workspace_hr_uae_payroll_calculate(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_payroll_calculate(text,uuid,jsonb) to authenticated;

create or replace function business_access.guard_uae_payroll_currency_on_run()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,business_access as $uae_currency_run$
declare workspace_country text; workspace_currency text;
begin
 if new.country_code='AE' then
  select country_code,currency_code into workspace_country,workspace_currency
   from public.workspace_settings where workspace_id=new.workspace_id;
  if workspace_country is distinct from 'AE' or workspace_currency is distinct from 'AED' then
   raise exception 'uae_payroll_requires_aed_workspace_currency';
  end if;
 end if;
 return new;
end; $uae_currency_run$;

create or replace function business_access.lock_uae_payroll_workspace_currency()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,business_access as $uae_currency_settings$
begin
 if old.country_code='AE'
   and (new.country_code is distinct from old.country_code or new.currency_code is distinct from old.currency_code)
   and exists(select 1 from public.workspace_hr_payroll_runs r where r.workspace_id=old.workspace_id and r.country_code='AE') then
  raise exception 'uae_payroll_currency_locked_by_history';
 end if;
 return new;
end; $uae_currency_settings$;

drop trigger if exists hr_uae_payroll_currency_guard on public.workspace_hr_payroll_runs;
create trigger hr_uae_payroll_currency_guard
before insert or update of country_code,status on public.workspace_hr_payroll_runs
for each row execute function business_access.guard_uae_payroll_currency_on_run();

drop trigger if exists hr_uae_payroll_workspace_currency_lock on public.workspace_settings;
create trigger hr_uae_payroll_workspace_currency_lock
before update of country_code,currency_code on public.workspace_settings
for each row execute function business_access.lock_uae_payroll_workspace_currency();

create or replace function public.main_workspace_hr_can_review(w text)
returns boolean language sql stable security definer set search_path=pg_catalog,public,business_access as $hr_review$
 select auth.uid() is not null and business_access.hr_permission(w,'hr.rules');
$hr_review$;
revoke all on function public.main_workspace_hr_can_review(text) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_can_review(text) to authenticated;

create or replace function public.main_workspace_hr_uae_review_queue(w text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,business_access as $uae_review_queue$
declare providers jsonb; payout_refs jsonb; batches jsonb;
begin
 if auth.uid() is null or not business_access.hr_permission(w,'hr.rules') then
  raise exception using errcode='42501',message='hr_rule_review_access_denied';
 end if;
 if not exists(select 1 from public.workspace_settings where workspace_id=w and country_code='AE') then
  raise exception 'uae_workspace_required';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',p.id,'provider_code',p.provider_code,'provider_name',p.provider_name,
   'integration_mode',p.integration_mode,'status',p.status,
   'provider_spec_version',p.provider_spec_version,
   'provider_spec_verified_at',p.provider_spec_verified_at,
   'provider_spec_source_url',p.provider_spec_source_url
 ) order by p.provider_name),'[]'::jsonb) into providers
 from public.workspace_hr_uae_wps_providers p where p.workspace_id=w;
 select coalesce(jsonb_agg(jsonb_build_object(
   'employee_id',r.employee_id,'employee_name',e.name,'provider_code',r.provider_code,
   'account_last4',r.account_last4,'verified_at',r.verified_at,'created_by',r.created_by
 ) order by e.name,r.provider_code),'[]'::jsonb) into payout_refs
 from public.workspace_hr_uae_employee_payout_refs r
 join public.workspace_hr_employees e on e.workspace_id=r.workspace_id and e.id=r.employee_id
 where r.workspace_id=w;
 select coalesce(jsonb_agg(jsonb_build_object(
   'period',b.period,'provider_code',b.provider_code,'status',b.status,
   'employee_count',b.employee_count,'total_net',b.total_net
 ) order by b.period desc),'[]'::jsonb) into batches
 from public.workspace_hr_uae_wps_batches b where b.workspace_id=w;
 return jsonb_build_object('providers',providers,'payout_refs',payout_refs,'batches',batches);
end; $uae_review_queue$;
revoke all on function public.main_workspace_hr_uae_review_queue(text) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_review_queue(text) to authenticated;

commit;
