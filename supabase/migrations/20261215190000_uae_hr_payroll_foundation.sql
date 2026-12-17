begin;

-- UAE employee records are independent of Plivex login accounts.
alter table public.workspace_hr_employees alter column user_id drop not null;
alter table public.workspace_hr_employees alter column state_code drop not null;
alter table public.workspace_hr_employees drop constraint if exists workspace_hr_employees_workspace_id_user_id_key;
create unique index if not exists hr_employee_user_unique
  on public.workspace_hr_employees(workspace_id,user_id) where user_id is not null;

create table public.workspace_hr_uae_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  employee_id uuid not null,
  employee_code text not null,
  employment_framework text not null check (employment_framework in ('mohre_mainland','difc','adgm','other_free_zone')),
  worker_category text not null check (worker_category in ('expatriate','uae_national','gcc_national')),
  contract_type text not null check (contract_type in ('full_time','part_time','temporary','flexible')),
  hire_date date not null,
  termination_date date,
  basic_salary numeric(16,2) not null check (basic_salary >= 0),
  housing_allowance numeric(16,2) not null default 0 check (housing_allowance >= 0),
  transport_allowance numeric(16,2) not null default 0 check (transport_allowance >= 0),
  other_fixed_allowances numeric(16,2) not null default 0 check (other_fixed_allowances >= 0),
  contracted_monthly_hours numeric(8,2) not null default 208 check (contracted_monthly_hours > 0),
  full_time_monthly_hours numeric(8,2) not null default 208 check (full_time_monthly_hours > 0),
  unpaid_absence_days numeric(8,3) not null default 0 check (unpaid_absence_days >= 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,employee_id),
  unique(workspace_id,employee_code),
  foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id)
);
create index hr_uae_profiles_workspace on public.workspace_hr_uae_profiles(workspace_id,hire_date);

alter table public.workspace_hr_uae_profiles enable row level security;
create policy hr_uae_profile_read on public.workspace_hr_uae_profiles
 for select to authenticated using (business_access.hr_permission(workspace_id,'hr.manage'));
revoke all on public.workspace_hr_uae_profiles from public,anon,authenticated;
grant select on public.workspace_hr_uae_profiles to authenticated;


-- Creates an employee record for a UAE workspace without requiring that person
-- to have a Plivex login. Profile creation is atomic with the employee record.
create function public.main_workspace_hr_uae_employee_create(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); cc text; employee_name text;
begin
  if actor is null or not exists (
    select 1 from public.workspace_members
    where workspace_id=w and user_id=actor and status='active'
  ) then raise exception using errcode='42501',message='hr_access_denied'; end if;
  if not business_access.hr_permission(w,'hr.manage') then
    raise exception using errcode='42501',message='hr_access_denied';
  end if;
  select country_code into strict cc from public.workspace_settings
    where workspace_id=w and business_os_hr_enabled;
  if cc <> 'AE' then raise exception 'uae_workspace_required'; end if;
  if k is null or jsonb_typeof(v) is distinct from 'object' then raise exception 'invalid_hr_employee'; end if;
  employee_name:=nullif(btrim(v->>'name'),'');
  if employee_name is null or nullif(btrim(v->>'employee_code'),'') is null then
    raise exception 'employee_name_and_code_required';
  end if;
  if exists(select 1 from public.workspace_hr_employees where workspace_id=w and id=k) then
    return jsonb_build_object('ok',true,'employee_id',k,'replayed',true);
  end if;
  insert into public.workspace_hr_employees(id,workspace_id,country_code,user_id,name,state_code,created_by)
    values(k,w,'AE',null,employee_name,null,actor);
  insert into public.workspace_hr_uae_profiles(
    workspace_id,employee_id,employee_code,employment_framework,worker_category,contract_type,
    hire_date,termination_date,basic_salary,housing_allowance,transport_allowance,
    other_fixed_allowances,contracted_monthly_hours,full_time_monthly_hours,unpaid_absence_days,created_by
  ) values (
    w,k,btrim(v->>'employee_code'),v->>'employment_framework',v->>'worker_category',v->>'contract_type',
    (v->>'hire_date')::date,nullif(v->>'termination_date','')::date,
    (v->>'basic_salary')::numeric,coalesce(nullif(v->>'housing_allowance','')::numeric,0),
    coalesce(nullif(v->>'transport_allowance','')::numeric,0),
    coalesce(nullif(v->>'other_fixed_allowances','')::numeric,0),
    coalesce(nullif(v->>'contracted_monthly_hours','')::numeric,208),
    coalesce(nullif(v->>'full_time_monthly_hours','')::numeric,208),
    coalesce(nullif(v->>'unpaid_absence_days','')::numeric,0),actor
  );
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.employee.create','hr_uae_employee',k::text,k,
      jsonb_build_object('employee_code',btrim(v->>'employee_code'),'framework',v->>'employment_framework'));
  return jsonb_build_object('ok',true,'employee_id',k,'replayed',false);
end; $$;
revoke all on function public.main_workspace_hr_uae_employee_create(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_employee_create(text,uuid,jsonb) to authenticated;

create table public.workspace_hr_uae_pay_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  employee_id uuid not null,
  effective_from date not null,
  effective_to date,
  item_type text not null check (item_type in ('earning','deduction','overtime','advance_repayment')),
  code text not null,
  amount numeric(16,2) not null check (amount >= 0),
  taxable_or_wage_treatment text not null default 'requires_review'
    check (taxable_or_wage_treatment in ('basic_wage','allowance','excluded','requires_review')),
  note text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from),
  foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id)
);
alter table public.workspace_hr_uae_pay_items enable row level security;
create policy hr_uae_pay_items_read on public.workspace_hr_uae_pay_items
 for select to authenticated using (business_access.hr_permission(workspace_id,'hr.manage'));
revoke all on public.workspace_hr_uae_pay_items from public,anon,authenticated;
grant select on public.workspace_hr_uae_pay_items to authenticated;

-- Do not infer pension rates or coverage. Only independently verified, effective-dated
-- rules can be used by a future payroll finalization workflow.
create table public.workspace_hr_uae_statutory_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  scheme text not null check (scheme in ('gpssa_federal','abu_dhabi_pension','sharjah_pension','gcc_extension','other')),
  worker_category text not null check (worker_category in ('uae_national','gcc_national')),
  employer_rate numeric(9,6) not null check (employer_rate between 0 and 1),
  employee_rate numeric(9,6) not null check (employee_rate between 0 and 1),
  contribution_salary_min numeric(16,2),
  contribution_salary_max numeric(16,2),
  effective_from date not null,
  effective_to date,
  source_url text not null,
  source_checked_at timestamptz not null,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from),
  check (contribution_salary_min is null or contribution_salary_min >= 0),
  check (contribution_salary_max is null or contribution_salary_max >= contribution_salary_min)
);
alter table public.workspace_hr_uae_statutory_rules enable row level security;
create policy hr_uae_statutory_read on public.workspace_hr_uae_statutory_rules
 for select to authenticated using (business_access.hr_permission(workspace_id,'hr.manage') or business_access.hr_permission(workspace_id,'hr.rules'));
revoke all on public.workspace_hr_uae_statutory_rules from public,anon,authenticated;
grant select on public.workspace_hr_uae_statutory_rules to authenticated;

create function public.uae_standard_expat_gratuity(
  p_basic_monthly numeric,
  p_service_days integer,
  p_unpaid_absence_days integer default 0
) returns numeric
language plpgsql immutable strict
set search_path=pg_catalog
as $$
declare eligible_days integer; years numeric; daily_basic numeric; amount numeric;
begin
  if p_basic_monthly < 0 or p_service_days < 0 or p_unpaid_absence_days < 0
     or p_unpaid_absence_days > p_service_days then
    raise exception 'invalid_gratuity_inputs';
  end if;
  eligible_days := p_service_days - p_unpaid_absence_days;
  if eligible_days < 365 then return 0; end if;
  years := eligible_days::numeric / 365;
  daily_basic := p_basic_monthly / 30;
  amount := least(
    (least(years,5) * 21 + greatest(years - 5,0) * 30) * daily_basic,
    p_basic_monthly * 24
  );
  return round(amount,2);
end;
$$;
revoke all on function public.uae_standard_expat_gratuity(numeric,integer,integer) from public,anon,authenticated;
grant execute on function public.uae_standard_expat_gratuity(numeric,integer,integer) to authenticated;


-- Read-only payroll preview. Statutory deductions are deliberately excluded until
-- the correct jurisdiction-specific rules have been verified and activated.
create function public.main_workspace_hr_uae_payroll_preview(w text,e uuid,p date)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare prof public.workspace_hr_uae_profiles%rowtype; emp public.workspace_hr_employees%rowtype;
  additions numeric(16,2); deductions numeric(16,2); gross numeric(16,2); net numeric(16,2);
  gratuity numeric(16,2):=0; days integer; period_end date;
begin
  if auth.uid() is null or not business_access.hr_permission(w,'hr.manage') then
    raise exception using errcode='42501',message='hr_access_denied';
  end if;
  if p is null or date_trunc('month',p)::date<>p then raise exception 'payroll_period_must_be_month_start'; end if;
  if not exists(select 1 from public.workspace_settings where workspace_id=w and country_code='AE' and business_os_hr_enabled) then
    raise exception 'uae_workspace_required';
  end if;
  select * into strict emp from public.workspace_hr_employees where workspace_id=w and id=e and country_code='AE' and deleted_at is null;
  select * into strict prof from public.workspace_hr_uae_profiles where workspace_id=w and employee_id=e;
  period_end:=(p+interval '1 month - 1 day')::date;
  select coalesce(sum(amount),0) into additions from public.workspace_hr_uae_pay_items
    where workspace_id=w and employee_id=e and item_type in ('earning','overtime')
      and effective_from<=period_end and (effective_to is null or effective_to>=p);
  select coalesce(sum(amount),0) into deductions from public.workspace_hr_uae_pay_items
    where workspace_id=w and employee_id=e and item_type in ('deduction','advance_repayment')
      and effective_from<=period_end and (effective_to is null or effective_to>=p);
  gross:=round(prof.basic_salary+prof.housing_allowance+prof.transport_allowance+prof.other_fixed_allowances+additions,2);
  net:=gross-deductions;
  if net<0 then raise exception 'negative_net_pay'; end if;
  if prof.employment_framework='mohre_mainland' and prof.worker_category='expatriate' and prof.contract_type='full_time'
     and prof.termination_date is not null and prof.termination_date>=prof.hire_date then
    days:=prof.termination_date-prof.hire_date+1;
    gratuity:=public.uae_standard_expat_gratuity(prof.basic_salary,days,ceil(prof.unpaid_absence_days)::integer);
  end if;
  return jsonb_build_object('employee_id',e,'period',p,'currency','AED','basic_salary',prof.basic_salary,
    'fixed_allowances',prof.housing_allowance+prof.transport_allowance+prof.other_fixed_allowances,
    'variable_earnings',additions,'deductions',deductions,'gross',gross,'net_before_statutory',net,
    'estimated_gratuity',gratuity,'preview_type','base_pay_only','attendance_adjustments','not_applied','statutory_status','not_calculated_requires_verified_rules',
    'framework',prof.employment_framework,'worker_category',prof.worker_category);
end; $$;
revoke all on function public.main_workspace_hr_uae_payroll_preview(text,uuid,date) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_payroll_preview(text,uuid,date) to authenticated;


create table public.workspace_hr_uae_documents (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 employee_id uuid not null,
 document_type text not null check(document_type in ('passport','emirates_id','residence_visa','work_permit','labour_contract','medical_insurance','other')),
 issue_date date,
 expiry_date date,
 issuing_authority text,
 status text not null default 'active' check(status in ('active','expired','renewal_in_progress','cancelled')),
 notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id),
 check(expiry_date is null or issue_date is null or expiry_date>=issue_date)
);
create index hr_uae_documents_expiry on public.workspace_hr_uae_documents(workspace_id,expiry_date);
alter table public.workspace_hr_uae_documents enable row level security;
create policy hr_uae_documents_read on public.workspace_hr_uae_documents for select to authenticated
 using(business_access.hr_permission(workspace_id,'hr.manage'));
revoke all on public.workspace_hr_uae_documents from public,anon,authenticated;
grant select on public.workspace_hr_uae_documents to authenticated;

create function public.main_workspace_hr_uae_pay_item_create(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $payitem$
declare actor uuid:=auth.uid(); emp uuid:=(v->>'employee_id')::uuid; item_id uuid:=coalesce(k,gen_random_uuid());
  effective_start date:=(v->>'effective_from')::date; effective_end date:=nullif(v->>'effective_to','')::date;
  item_kind text:=v->>'item_type'; item_code text:=btrim(v->>'code'); item_amount numeric:=(v->>'amount')::numeric;
  wage_treatment text:=coalesce(v->>'taxable_or_wage_treatment','requires_review'); item_note text:=nullif(v->>'note','');
  existing public.workspace_hr_uae_pay_items%rowtype;
begin
 if actor is null or not business_access.hr_permission(w,'hr.manage') then raise exception using errcode='42501',message='hr_access_denied'; end if;
 if not exists(select 1 from public.workspace_settings where workspace_id=w and country_code='AE' and business_os_hr_enabled) then raise exception 'uae_workspace_required'; end if;
 if not exists(select 1 from public.workspace_hr_uae_profiles where workspace_id=w and employee_id=emp) then raise exception 'uae_employee_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':uae_pay_item:'||item_id::text,0));
 select * into existing from public.workspace_hr_uae_pay_items where id=item_id;
 if found then
  if existing.workspace_id<>w or existing.employee_id<>emp or existing.effective_from<>effective_start
    or existing.effective_to is distinct from effective_end or existing.item_type<>item_kind
    or existing.code<>item_code or existing.amount<>item_amount
    or existing.taxable_or_wage_treatment<>wage_treatment or existing.note is distinct from item_note
    or existing.created_by<>actor then raise exception 'hr_pay_item_idempotency_conflict'; end if;
  return jsonb_build_object('ok',true,'item_id',item_id,'replayed',true);
 end if;
 insert into public.workspace_hr_uae_pay_items(id,workspace_id,employee_id,effective_from,effective_to,item_type,code,amount,taxable_or_wage_treatment,note,created_by)
 values(item_id,w,emp,effective_start,effective_end,item_kind,item_code,item_amount,wage_treatment,item_note,actor);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.uae.pay_item.create','hr_uae_pay_item',item_id::text,item_id,jsonb_build_object('employee_id',emp,'item_type',item_kind));
 return jsonb_build_object('ok',true,'item_id',item_id,'replayed',false);
end; $payitem$;
revoke all on function public.main_workspace_hr_uae_pay_item_create(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_pay_item_create(text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_uae_document_create(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); emp uuid:=(v->>'employee_id')::uuid; doc_id uuid:=coalesce(k,gen_random_uuid());
begin
 if actor is null or not business_access.hr_permission(w,'hr.manage') then raise exception using errcode='42501',message='hr_access_denied'; end if;
 if not exists(select 1 from public.workspace_settings where workspace_id=w and country_code='AE' and business_os_hr_enabled) then raise exception 'uae_workspace_required'; end if;
 if not exists(select 1 from public.workspace_hr_uae_profiles where workspace_id=w and employee_id=emp) then raise exception 'uae_employee_required'; end if;
 insert into public.workspace_hr_uae_documents(id,workspace_id,employee_id,document_type,issue_date,expiry_date,issuing_authority,status,notes,created_by)
 values(doc_id,w,emp,v->>'document_type',nullif(v->>'issue_date','')::date,nullif(v->>'expiry_date','')::date,
  nullif(v->>'issuing_authority',''),coalesce(v->>'status','active'),nullif(v->>'notes',''),actor);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.uae.document.create','hr_uae_document',doc_id::text,doc_id,jsonb_build_object('employee_id',emp,'document_type',v->>'document_type'));
 return jsonb_build_object('ok',true,'document_id',doc_id);
end; $$;
revoke all on function public.main_workspace_hr_uae_document_create(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_document_create(text,uuid,jsonb) to authenticated;


create function public.main_workspace_hr_uae_statutory_rule_create(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); rid uuid:=coalesce(k,gen_random_uuid()); checked timestamptz:=(v->>'source_checked_at')::timestamptz;
begin
 if actor is null or not business_access.hr_permission(w,'hr.rules') then raise exception using errcode='42501',message='hr_rule_access_denied'; end if;
 if not exists(select 1 from public.workspace_settings where workspace_id=w and country_code='AE' and business_os_hr_enabled) then raise exception 'uae_workspace_required'; end if;
 if checked is null or checked>now() or checked<now()-interval '30 days' then raise exception 'statutory_source_must_be_checked_within_30_days'; end if;
 if (v->>'source_url') !~ '^https://' then raise exception 'https_statutory_source_required'; end if;
 insert into public.workspace_hr_uae_statutory_rules(id,workspace_id,scheme,worker_category,employer_rate,employee_rate,
  contribution_salary_min,contribution_salary_max,effective_from,effective_to,source_url,source_checked_at,created_by)
 values(rid,w,v->>'scheme',v->>'worker_category',(v->>'employer_rate')::numeric,(v->>'employee_rate')::numeric,
  nullif(v->>'contribution_salary_min','')::numeric,nullif(v->>'contribution_salary_max','')::numeric,
  (v->>'effective_from')::date,nullif(v->>'effective_to','')::date,v->>'source_url',checked,actor);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.uae.statutory_rule.create','hr_uae_statutory_rule',rid::text,rid,
  jsonb_build_object('scheme',v->>'scheme','worker_category',v->>'worker_category','effective_from',v->>'effective_from'));
 return jsonb_build_object('ok',true,'rule_id',rid,'verified',false);
end; $$;
revoke all on function public.main_workspace_hr_uae_statutory_rule_create(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_statutory_rule_create(text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_uae_statutory_rule_verify(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); r uuid:=(v->>'rule_id')::uuid; rule public.workspace_hr_uae_statutory_rules%rowtype;
begin
 if actor is null or not business_access.hr_permission(w,'hr.rules') then raise exception using errcode='42501',message='hr_rule_access_denied'; end if;
 select * into strict rule from public.workspace_hr_uae_statutory_rules where workspace_id=w and id=r for update;
 if rule.source_checked_at>now() or rule.source_checked_at<now()-interval '30 days' then raise exception 'statutory_source_stale_recheck_required'; end if;
 update public.workspace_hr_uae_statutory_rules set verified_by=actor,verified_at=now() where id=r;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.uae.statutory_rule.verify','hr_uae_statutory_rule',r::text,r,jsonb_build_object('scheme',rule.scheme,'source_url',rule.source_url));
 return jsonb_build_object('ok',true,'rule_id',r,'verified',true);
end; $$;
revoke all on function public.main_workspace_hr_uae_statutory_rule_verify(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_statutory_rule_verify(text,uuid,jsonb) to authenticated;

commit;
