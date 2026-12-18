begin;

-- Resolve the two external dependencies without inventing partner formats or pension rates.
-- WPS is provider-neutral until an MOHRE-approved institution supplies its current API/file contract.
alter table public.workspace_hr_uae_profiles
  add column if not exists pension_scheme text
    check (pension_scheme is null or pension_scheme in ('gpssa_federal','abu_dhabi_pension','sharjah_pension','gcc_extension','not_applicable')),
  add column if not exists pension_first_insured_date date,
  add column if not exists pension_law_code text
    check (pension_law_code is null or pension_law_code in ('federal_law_7_1999','federal_law_57_2023','abu_dhabi_law','sharjah_law','gcc_extension')),
  add column if not exists pension_employment_sector text not null default 'private'
    check (pension_employment_sector in ('private','government')),
  add column if not exists pension_registration_status text not null default 'unknown'
    check (pension_registration_status in ('unknown','not_required','pending','registered','suspended'));

alter table public.workspace_hr_uae_statutory_rules
  add column if not exists law_code text,
  add column if not exists employment_sector text not null default 'private'
    check (employment_sector in ('private','government')),
  add column if not exists first_insured_from date,
  add column if not exists first_insured_to date,
  add column if not exists salary_basis text not null default 'basic_plus_fixed_allowances'
    check (salary_basis in ('basic_only','basic_plus_fixed_allowances')),
  add column if not exists government_rate numeric(9,6) not null default 0
    check (government_rate between 0 and 1),
  add column if not exists government_support_salary_limit numeric(16,2),
  add column if not exists source_title text,
  add constraint hr_uae_pension_cohort_dates_check
    check (first_insured_to is null or first_insured_from is null or first_insured_to >= first_insured_from);

create index if not exists hr_uae_pension_rule_lookup
  on public.workspace_hr_uae_statutory_rules
    (workspace_id,scheme,worker_category,employment_sector,effective_from,effective_to);

-- Provider configuration contains references, never credentials or bank account secrets.
create table public.workspace_hr_uae_wps_providers (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  provider_code text not null,
  provider_name text not null,
  integration_mode text not null check (integration_mode in ('api','sif_file')),
  status text not null default 'unconfigured'
    check (status in ('unconfigured','sandbox','active','suspended')),
  provider_spec_version text,
  provider_spec_verified_at timestamptz,
  provider_spec_verified_by uuid references auth.users(id),
  provider_spec_source_url text,
  credential_secret_ref text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,provider_code),
  check (provider_spec_source_url is null or provider_spec_source_url ~ '^https://')
);
alter table public.workspace_hr_uae_wps_providers enable row level security;
create policy hr_uae_wps_provider_read on public.workspace_hr_uae_wps_providers
  for select to authenticated using (business_access.hr_permission(workspace_id,'hr.manage'));
revoke all on public.workspace_hr_uae_wps_providers from public,anon,authenticated;
grant select on public.workspace_hr_uae_wps_providers to authenticated;

create table public.workspace_hr_uae_employee_payout_refs (
  workspace_id text not null references public.workspace_settings(workspace_id),
  employee_id uuid not null,
  provider_code text not null,
  provider_employee_ref text not null,
  account_last4 text,
  verified_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  primary key(workspace_id,employee_id,provider_code),
  foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id),
  check (account_last4 is null or account_last4 ~ '^[0-9]{4}$')
);
alter table public.workspace_hr_uae_employee_payout_refs enable row level security;
create policy hr_uae_payout_ref_read on public.workspace_hr_uae_employee_payout_refs
  for select to authenticated using (business_access.hr_permission(workspace_id,'hr.manage'));
revoke all on public.workspace_hr_uae_employee_payout_refs from public,anon,authenticated;
grant select on public.workspace_hr_uae_employee_payout_refs to authenticated;

create table public.workspace_hr_uae_wps_batches (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  payroll_run_id uuid not null,
  provider_code text not null,
  period date not null,
  status text not null default 'awaiting_provider_spec'
    check (status in ('awaiting_provider_spec','awaiting_provider_activation','awaiting_employee_payout_refs','ready_for_adapter','submitted','accepted','rejected','reconciled','cancelled')),
  provider_spec_version text,
  employee_count integer not null default 0 check (employee_count >= 0),
  total_net numeric(16,2) not null default 0 check (total_net >= 0),
  payload_sha256 text,
  provider_batch_ref text,
  submitted_at timestamptz,
  reconciled_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(workspace_id,payroll_run_id) references public.workspace_hr_payroll_runs(workspace_id,id),
  unique(workspace_id,payroll_run_id,provider_code)
);
alter table public.workspace_hr_uae_wps_batches enable row level security;
create policy hr_uae_wps_batch_read on public.workspace_hr_uae_wps_batches
  for select to authenticated using (business_access.hr_permission(workspace_id,'hr.manage'));
revoke all on public.workspace_hr_uae_wps_batches from public,anon,authenticated;
grant select on public.workspace_hr_uae_wps_batches to authenticated;

-- Preview only: never silently applies a pension rate or writes a payroll deduction.
create function public.main_workspace_hr_uae_pension_preview(w text,e uuid,p date)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare prof public.workspace_hr_uae_profiles%rowtype;
  rule public.workspace_hr_uae_statutory_rules%rowtype;
  period_end date; salary_basis numeric(16,2); contribution_basis numeric(16,2);
  employee_amount numeric(16,2); employer_amount numeric(16,2); government_amount numeric(16,2);
begin
  if auth.uid() is null or not business_access.hr_permission(w,'hr.manage') then
    raise exception using errcode='42501',message='hr_access_denied';
  end if;
  if p is null or date_trunc('month',p)::date <> p then
    raise exception 'payroll_period_must_be_month_start';
  end if;
  if not exists(select 1 from public.workspace_settings
    where workspace_id=w and country_code='AE' and business_os_hr_enabled) then
    raise exception 'uae_workspace_required';
  end if;
  select * into strict prof from public.workspace_hr_uae_profiles
    where workspace_id=w and employee_id=e;
  if prof.worker_category not in ('uae_national','gcc_national')
     or prof.pension_scheme is null or prof.pension_scheme='not_applicable'
     or prof.pension_first_insured_date is null or prof.pension_law_code is null
     or prof.pension_registration_status <> 'registered' then
    return jsonb_build_object('status','classification_required','employee_id',e,
      'message','Pension scheme and first-ever insured date must be confirmed before calculation.');
  end if;
  period_end := (p + interval '1 month - 1 day')::date;
  select * into rule from public.workspace_hr_uae_statutory_rules
    where workspace_id=w and scheme=prof.pension_scheme
      and law_code=prof.pension_law_code and law_code is not null
      and first_insured_from is not null
      and worker_category=prof.worker_category
      and employment_sector=prof.pension_employment_sector
      and effective_from<=p and (effective_to is null or effective_to>=period_end)
      and (first_insured_from is null or first_insured_from<=prof.pension_first_insured_date)
      and (first_insured_to is null or first_insured_to>=prof.pension_first_insured_date)
      and source_checked_at<=now() and source_checked_at>=now()-interval '30 days'
      and verified_at is not null
    order by effective_from desc,verified_at desc limit 1;
  if not found then
    return jsonb_build_object('status','verified_rule_missing','employee_id',e,
      'scheme',prof.pension_scheme,'law_code',prof.pension_law_code,'first_insured_date',prof.pension_first_insured_date,
      'message','No current verified rule matches this employee cohort. Payroll must not apply a default rate.');
  end if;
  salary_basis := case rule.salary_basis
    when 'basic_only' then prof.basic_salary
    else prof.basic_salary+prof.housing_allowance+prof.transport_allowance+prof.other_fixed_allowances
  end;
  if rule.contribution_salary_min is not null and salary_basis < rule.contribution_salary_min then
    return jsonb_build_object('status','salary_below_rule_minimum','employee_id',e,
      'minimum_contribution_salary',rule.contribution_salary_min,'actual_salary_basis',salary_basis,
      'message','Salary is below this rule minimum; no contribution amount was estimated.');
  end if;
  contribution_basis := salary_basis;
  if rule.contribution_salary_max is not null then
    contribution_basis := least(contribution_basis,rule.contribution_salary_max);
  end if;
  employee_amount := round(contribution_basis*rule.employee_rate,2);
  employer_amount := round(contribution_basis*rule.employer_rate,2);
  government_amount := case
    when rule.government_support_salary_limit is null
      or contribution_basis < rule.government_support_salary_limit
    then round(contribution_basis*rule.government_rate,2)
    else 0 end;
  return jsonb_build_object('status','preview','employee_id',e,'period',p,
    'scheme',rule.scheme,'law_code',rule.law_code,'rule_id',rule.id,
    'salary_basis',rule.salary_basis,'contribution_salary',contribution_basis,
    'employee_contribution',employee_amount,'employer_contribution',employer_amount,
    'government_support_reference',government_amount,'source_url',rule.source_url,
    'source_checked_at',rule.source_checked_at,'effective_from',rule.effective_from,
    'effective_to',rule.effective_to,'applied_to_payroll',false);
end; $$;
revoke all on function public.main_workspace_hr_uae_pension_preview(text,uuid,date) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_pension_preview(text,uuid,date) to authenticated;


-- Provider specification verification is a separate human review; activation still
-- requires a real provider contract and credentials managed outside this table.
create function public.main_workspace_hr_uae_wps_provider_verify(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); provider public.workspace_hr_uae_wps_providers%rowtype;
begin
  if actor is null or not business_access.hr_permission(w,'hr.rules') then
    raise exception using errcode='42501',message='hr_rule_access_denied';
  end if;
  select * into strict provider from public.workspace_hr_uae_wps_providers
    where workspace_id=w and id=k for update;
  if provider.created_by=actor then raise exception 'independent_provider_review_required'; end if;
  if nullif(btrim(v->>'provider_spec_version'),'') is null
     or nullif(btrim(v->>'provider_spec_source_url'),'') is null
     or (v->>'provider_spec_source_url') !~ '^https://'
     or nullif(btrim(v->>'review_note'),'') is null then
    raise exception 'verified_provider_spec_version_source_and_review_required';
  end if;
  update public.workspace_hr_uae_wps_providers
    set provider_spec_version=btrim(v->>'provider_spec_version'),
        provider_spec_source_url=v->>'provider_spec_source_url',
        provider_spec_verified_at=now(),provider_spec_verified_by=actor,
        status='sandbox',updated_at=now()
    where workspace_id=w and id=k;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.wps.provider.verify','hr_uae_wps_provider',k::text,k,
      jsonb_build_object('provider_code',provider.provider_code,'mode',provider.integration_mode,
        'spec_version',v->>'provider_spec_version','source_url',v->>'provider_spec_source_url',
        'review_note',v->>'review_note'));
  return jsonb_build_object('ok',true,'provider_id',k,'status','sandbox');
end; $$;
revoke all on function public.main_workspace_hr_uae_wps_provider_verify(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_wps_provider_verify(text,uuid,jsonb) to authenticated;

-- Prevent a rule author from self-approving pension/statutory rates.
create or replace function public.main_workspace_hr_uae_statutory_rule_verify(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); r uuid:=(v->>'rule_id')::uuid;
  rule public.workspace_hr_uae_statutory_rules%rowtype;
begin
  if actor is null or not business_access.hr_permission(w,'hr.rules') then
    raise exception using errcode='42501',message='hr_rule_access_denied';
  end if;
  select * into strict rule from public.workspace_hr_uae_statutory_rules
    where workspace_id=w and id=r for update;
  if rule.created_by=actor then raise exception 'independent_rule_review_required'; end if;
  if rule.source_checked_at>now() or rule.source_checked_at<now()-interval '30 days'
     or rule.source_url !~ '^https://' then
    raise exception 'statutory_source_stale_or_invalid_recheck_required';
  end if;
  update public.workspace_hr_uae_statutory_rules
    set verified_by=actor,verified_at=now()
    where workspace_id=w and id=r;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.statutory_rule.verify','hr_uae_statutory_rule',r::text,r,
      jsonb_build_object('scheme',rule.scheme,'source_url',rule.source_url,'law_code',rule.law_code));
  return jsonb_build_object('ok',true,'rule_id',r,'verified',true);
end; $$;
revoke all on function public.main_workspace_hr_uae_statutory_rule_verify(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_statutory_rule_verify(text,uuid,jsonb) to authenticated;


create function public.main_workspace_hr_uae_wps_provider_create(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $wps_provider_create$
declare actor uuid:=auth.uid(); code text:=lower(btrim(v->>'provider_code')); provider_id uuid:=coalesce(k,gen_random_uuid());
begin
  if actor is null or not business_access.hr_permission(w,'hr.manage') then
    raise exception using errcode='42501',message='hr_access_denied';
  end if;
  if not exists(select 1 from public.workspace_settings
    where workspace_id=w and country_code='AE' and business_os_hr_enabled) then
    raise exception 'uae_workspace_required';
  end if;
  if length(code) not between 2 and 40 or code ~ '[^a-z0-9_]' or nullif(btrim(v->>'provider_name'),'') is null
     or v->>'integration_mode' not in ('api','sif_file') then
    raise exception 'invalid_wps_provider_configuration';
  end if;
  insert into public.workspace_hr_uae_wps_providers(id,workspace_id,provider_code,provider_name,integration_mode,created_by)
    values(provider_id,w,code,btrim(v->>'provider_name'),v->>'integration_mode',actor);
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.wps.provider.create','hr_uae_wps_provider',provider_id::text,provider_id,
      jsonb_build_object('provider_code',code,'integration_mode',v->>'integration_mode'));
  return jsonb_build_object('ok',true,'provider_code',code,'status','unconfigured');
end; $wps_provider_create$;
revoke all on function public.main_workspace_hr_uae_wps_provider_create(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_wps_provider_create(text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_uae_payout_ref_set(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $wps_payout_set$
declare actor uuid:=auth.uid(); emp uuid:=(v->>'employee_id')::uuid; code text:=lower(btrim(v->>'provider_code'));
begin
  if actor is null or not business_access.hr_permission(w,'hr.manage') then
    raise exception using errcode='42501',message='hr_access_denied';
  end if;
  if not exists(select 1 from public.workspace_hr_uae_profiles where workspace_id=w and employee_id=emp) then
    raise exception 'uae_employee_required';
  end if;
  if not exists(select 1 from public.workspace_hr_uae_wps_providers
    where workspace_id=w and provider_code=code and status in ('sandbox','active')
      and provider_spec_verified_at is not null
      and provider_spec_verified_at>=now()-interval '30 days') then
    raise exception 'verified_wps_provider_required';
  end if;
  if nullif(btrim(v->>'provider_employee_ref'),'') is null then
    raise exception 'provider_employee_reference_required';
  end if;
  insert into public.workspace_hr_uae_employee_payout_refs
    (workspace_id,employee_id,provider_code,provider_employee_ref,account_last4,created_by)
  values(w,emp,code,btrim(v->>'provider_employee_ref'),nullif(v->>'account_last4',''),actor)
  on conflict(workspace_id,employee_id,provider_code) do update
    set provider_employee_ref=excluded.provider_employee_ref,
        account_last4=excluded.account_last4,verified_at=null,
        created_by=actor,created_at=now();
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.wps.payout_ref.set','hr_uae_employee_payout_ref',emp::text,k,
      jsonb_build_object('provider_code',code,'account_last4',nullif(v->>'account_last4','')));
  return jsonb_build_object('ok',true,'employee_id',emp,'verified',false);
end; $wps_payout_set$;
revoke all on function public.main_workspace_hr_uae_payout_ref_set(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_payout_ref_set(text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_uae_payout_ref_verify(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $wps_payout_verify$
declare actor uuid:=auth.uid(); emp uuid:=(v->>'employee_id')::uuid; code text:=lower(btrim(v->>'provider_code'));
  ref_row public.workspace_hr_uae_employee_payout_refs%rowtype;
begin
  if actor is null or not business_access.hr_permission(w,'hr.rules') then
    raise exception using errcode='42501',message='hr_rule_access_denied';
  end if;
  select * into strict ref_row from public.workspace_hr_uae_employee_payout_refs
    where workspace_id=w and employee_id=emp and provider_code=code for update;
  if ref_row.created_by=actor then raise exception 'independent_payout_ref_review_required'; end if;
  update public.workspace_hr_uae_employee_payout_refs set verified_at=now()
    where workspace_id=w and employee_id=emp and provider_code=code;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.wps.payout_ref.verify','hr_uae_employee_payout_ref',emp::text,k,
      jsonb_build_object('provider_code',code,'account_last4',ref_row.account_last4));
  return jsonb_build_object('ok',true,'employee_id',emp,'verified',true);
end; $wps_payout_verify$;
revoke all on function public.main_workspace_hr_uae_payout_ref_verify(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_payout_ref_verify(text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_uae_wps_batch_prepare(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $wps_batch_prepare$
declare actor uuid:=auth.uid(); target_run_id uuid:=(v->>'payroll_run_id')::uuid;
  batch_id uuid:=coalesce(k,gen_random_uuid()); code text:=lower(btrim(v->>'provider_code')); run_row public.workspace_hr_payroll_runs%rowtype;
  provider public.workspace_hr_uae_wps_providers%rowtype; employee_total integer; refs_total integer;
  batch_status text; total_amount numeric(16,2);
begin
  if actor is null or not business_access.hr_permission(w,'hr.manage') then
    raise exception using errcode='42501',message='hr_access_denied';
  end if;
  select * into strict run_row from public.workspace_hr_payroll_runs
    where workspace_id=w and id=target_run_id and country_code='AE' and deleted_at is null for update;
  if run_row.status<>'finalized' then raise exception 'finalized_uae_payroll_required'; end if;
  select * into strict provider from public.workspace_hr_uae_wps_providers
    where workspace_id=w and provider_code=code;
  select count(*),coalesce(sum(net),0) into employee_total,total_amount
    from public.workspace_hr_payslips where workspace_id=w and run_id=target_run_id and deleted_at is null;
  if employee_total=0 then raise exception 'payroll_has_no_payslips'; end if;
  select count(*) into refs_total from public.workspace_hr_payslips p
    join public.workspace_hr_uae_employee_payout_refs r
      on r.workspace_id=p.workspace_id and r.employee_id=p.employee_id
      and r.provider_code=code and r.verified_at is not null
    where p.workspace_id=w and p.run_id=target_run_id and p.deleted_at is null;
  batch_status:=case
    when provider.provider_spec_verified_at is null
      or provider.provider_spec_verified_at<now()-interval '30 days'
      then 'awaiting_provider_spec'
    when provider.status<>'active' then 'awaiting_provider_activation'
    when refs_total<>employee_total then 'awaiting_employee_payout_refs'
    else 'ready_for_adapter' end;
  if exists(select 1 from public.workspace_hr_uae_wps_batches
    where workspace_id=w and payroll_run_id=target_run_id and provider_code=code
      and status not in ('awaiting_provider_spec','awaiting_employee_payout_refs','ready_for_adapter')) then
    raise exception 'wps_batch_already_submitted_or_reconciled';
  end if;
  insert into public.workspace_hr_uae_wps_batches
    (id,workspace_id,payroll_run_id,provider_code,period,status,provider_spec_version,
     employee_count,total_net,created_by)
  values(batch_id,w,target_run_id,code,run_row.period,batch_status,
    provider.provider_spec_version,employee_total,total_amount,actor)
  on conflict(workspace_id,payroll_run_id,provider_code) do update
    set status=excluded.status,provider_spec_version=excluded.provider_spec_version,
      employee_count=excluded.employee_count,total_net=excluded.total_net,updated_at=now()
    where public.workspace_hr_uae_wps_batches.status in
      ('awaiting_provider_spec','awaiting_provider_activation','awaiting_employee_payout_refs','ready_for_adapter');
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.wps.batch.prepare','hr_uae_wps_batch',batch_id::text,batch_id,
      jsonb_build_object('run_id',target_run_id,'provider_code',code,'status',batch_status,
        'employee_count',employee_total,'total_net',total_amount));
  return jsonb_build_object('ok',true,'status',batch_status,'employee_count',employee_total,'total_net',total_amount);
end; $wps_batch_prepare$;
revoke all on function public.main_workspace_hr_uae_wps_batch_prepare(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_wps_batch_prepare(text,uuid,jsonb) to authenticated;


create function public.main_workspace_hr_uae_pension_profile_set(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $pension_profile_set$
declare actor uuid:=auth.uid(); emp uuid:=(v->>'employee_id')::uuid;
  prof public.workspace_hr_uae_profiles%rowtype; scheme text:=v->>'pension_scheme';
  law text:=nullif(v->>'pension_law_code',''); insured_date date:=nullif(v->>'pension_first_insured_date','')::date;
  registration text:=coalesce(v->>'pension_registration_status','unknown');
  sector text:=coalesce(v->>'pension_employment_sector','private');
begin
  if actor is null or not business_access.hr_permission(w,'hr.manage') then
    raise exception using errcode='42501',message='hr_access_denied';
  end if;
  select * into strict prof from public.workspace_hr_uae_profiles
    where workspace_id=w and employee_id=emp for update;
  if prof.worker_category not in ('uae_national','gcc_national') then
    if scheme is distinct from 'not_applicable' then raise exception 'pension_not_applicable_to_worker_category'; end if;
    scheme:='not_applicable'; law:=null; insured_date:=null; registration:='not_required';
  else
    if scheme is null or scheme not in ('gpssa_federal','abu_dhabi_pension','sharjah_pension','gcc_extension') then
      raise exception 'pension_scheme_required_for_eligible_worker';
    end if;
    if law is null then raise exception 'pension_law_cohort_required'; end if;
    if (scheme='gpssa_federal' and law not in ('federal_law_7_1999','federal_law_57_2023'))
      or (scheme='abu_dhabi_pension' and law<>'abu_dhabi_law')
      or (scheme='sharjah_pension' and law<>'sharjah_law')
      or (scheme='gcc_extension' and law<>'gcc_extension') then
      raise exception 'pension_scheme_law_mismatch';
    end if;
    if insured_date is null or insured_date>current_date then raise exception 'valid_first_insured_date_required'; end if;
    if registration not in ('pending','registered','suspended') then raise exception 'valid_pension_registration_status_required'; end if;
  end if;
  if sector not in ('private','government') then raise exception 'invalid_pension_employment_sector'; end if;
  update public.workspace_hr_uae_profiles set pension_scheme=scheme,pension_law_code=law,
    pension_first_insured_date=insured_date,pension_registration_status=registration,
    pension_employment_sector=sector,updated_at=now()
    where workspace_id=w and employee_id=emp;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.pension.profile.set','hr_uae_employee',emp::text,k,
      jsonb_build_object('scheme',scheme,'law_code',law,'registration_status',registration,'sector',sector));
  return jsonb_build_object('ok',true,'employee_id',emp,'pension_scheme',scheme,'law_code',law,'registration_status',registration);
end; $pension_profile_set$;
revoke all on function public.main_workspace_hr_uae_pension_profile_set(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_pension_profile_set(text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_uae_pension_rule_create(w text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $pension_rule_create$
declare actor uuid:=auth.uid(); rid uuid:=coalesce(k,gen_random_uuid());
  checked timestamptz:=(v->>'source_checked_at')::timestamptz;
begin
  if actor is null or not business_access.hr_permission(w,'hr.rules') then
    raise exception using errcode='42501',message='hr_rule_access_denied';
  end if;
  if not exists(select 1 from public.workspace_settings where workspace_id=w and country_code='AE' and business_os_hr_enabled) then
    raise exception 'uae_workspace_required';
  end if;
  if checked is null or checked>now() or checked<now()-interval '30 days'
     or (v->>'source_url') !~ '^https://' then
    raise exception 'current_https_statutory_source_required';
  end if;
  if nullif(btrim(v->>'law_code'),'') is null
     or nullif(btrim(v->>'first_insured_from'),'') is null
     or nullif(btrim(v->>'source_title'),'') is null then
    raise exception 'pension_law_cohort_and_source_title_required';
  end if;
  if (v->>'scheme'='gpssa_federal' and v->>'law_code' not in ('federal_law_7_1999','federal_law_57_2023'))
    or (v->>'scheme'='abu_dhabi_pension' and v->>'law_code'<>'abu_dhabi_law')
    or (v->>'scheme'='sharjah_pension' and v->>'law_code'<>'sharjah_law')
    or (v->>'scheme'='gcc_extension' and v->>'law_code'<>'gcc_extension') then
    raise exception 'pension_scheme_law_mismatch';
  end if;
  insert into public.workspace_hr_uae_statutory_rules
    (id,workspace_id,scheme,worker_category,employer_rate,employee_rate,
     contribution_salary_min,contribution_salary_max,effective_from,effective_to,
     source_url,source_checked_at,created_by,law_code,employment_sector,
     first_insured_from,first_insured_to,salary_basis,government_rate,
     government_support_salary_limit,source_title)
  values
    (rid,w,v->>'scheme',v->>'worker_category',(v->>'employer_rate')::numeric,(v->>'employee_rate')::numeric,
     nullif(v->>'contribution_salary_min','')::numeric,nullif(v->>'contribution_salary_max','')::numeric,
     (v->>'effective_from')::date,nullif(v->>'effective_to','')::date,
     v->>'source_url',checked,actor,v->>'law_code',coalesce(v->>'employment_sector','private'),
     (v->>'first_insured_from')::date,nullif(v->>'first_insured_to','')::date,
     coalesce(v->>'salary_basis','basic_plus_fixed_allowances'),coalesce(nullif(v->>'government_rate','')::numeric,0),
     nullif(v->>'government_support_salary_limit','')::numeric,v->>'source_title');
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
    values(w,actor,'hr.uae.pension.rule.create','hr_uae_statutory_rule',rid::text,rid,
      jsonb_build_object('scheme',v->>'scheme','law_code',v->>'law_code',
        'worker_category',v->>'worker_category','first_insured_from',v->>'first_insured_from'));
  return jsonb_build_object('ok',true,'rule_id',rid,'verified',false);
end; $pension_rule_create$;
revoke all on function public.main_workspace_hr_uae_pension_rule_create(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_uae_pension_rule_create(text,uuid,jsonb) to authenticated;

commit;
