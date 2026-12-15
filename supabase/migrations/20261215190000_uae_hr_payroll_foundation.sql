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
  foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id)
);
create index hr_uae_profiles_workspace on public.workspace_hr_uae_profiles(workspace_id,hire_date);

alter table public.workspace_hr_uae_profiles enable row level security;
create policy hr_uae_profile_read on public.workspace_hr_uae_profiles
 for select to authenticated using (business_access.hr_permission(workspace_id,'hr.manage'));
revoke all on public.workspace_hr_uae_profiles from public,anon,authenticated;
grant select on public.workspace_hr_uae_profiles to authenticated;

create table public.workspace_hr_uae_pay_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  employee_id uuid not null,
  effective_from date not null,
  item_type text not null check (item_type in ('earning','deduction','overtime','advance_repayment')),
  code text not null,
  amount numeric(16,2) not null check (amount >= 0),
  taxable_or_wage_treatment text not null default 'requires_review'
    check (taxable_or_wage_treatment in ('basic_wage','allowance','excluded','requires_review')),
  note text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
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

commit;
