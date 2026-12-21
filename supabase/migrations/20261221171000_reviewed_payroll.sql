-- Accountant-reviewed monthly assessments for additional markets. Use existing
-- payroll runs, published slip RLS, approvals and journal posting.
create function business_access.pay_components(cc text) returns jsonb
 language sql immutable set search_path='' as $$
 select case cc
 when 'US' then '{"currency":"USD","employee":["Federal withholding","State and local","Social Security","Medicare","Additional Medicare","Other deductions"],"employer":["Social Security","Medicare","FUTA","State unemployment","Other employer contributions"]}'
 when 'GB' then '{"currency":"GBP","employee":["PAYE","National Insurance","Pension","Student loans","Other deductions"],"employer":["National Insurance","Pension","Other employer contributions"]}'
 when 'CA' then '{"currency":"CAD","employee":["Federal withholding","Provincial withholding","CPP or QPP","CPP2 or QPP2","EI","QPIP","Other deductions"],"employer":["CPP or QPP","CPP2 or QPP2","EI","QPIP","Other employer contributions"]}'
 when 'AU' then '{"currency":"AUD","employee":["PAYG withholding","Study loan withholding","Other deductions"],"employer":["Superannuation","Other employer contributions"]}'
 when 'SG' then '{"currency":"SGD","employee":["CPF","Community funds","Other deductions"],"employer":["CPF","Skills Development Levy","Foreign worker levy","Other employer contributions"]}'
 end::jsonb
$$;

create function business_access.assess_pay(cc text, inputs jsonb) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare spec jsonb:=business_access.pay_components(cc); gross numeric; side text; name text; item jsonb;
 base numeric; rate numeric; amount numeric; withheld numeric:=0; contributions numeric:=0; result jsonb:='{}';
begin
 if spec is null or jsonb_typeof(inputs) is distinct from 'object' or inputs->>'country' is distinct from cc
 or inputs->>'currency' is distinct from spec->>'currency'
 or coalesce(length(trim(inputs->>'basis')),0) not between 8 and 300
 or coalesce(inputs->>'gross','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' then raise exception 'INVALID_PAY_ASSESSMENT'; end if;
 gross:=(inputs->>'gross')::numeric;
 if gross<=0 then raise exception 'POSITIVE_GROSS_REQUIRED'; end if;
 foreach side in array array['employee','employer'] loop
  if jsonb_typeof(inputs->side) is distinct from 'object' or (inputs->side) - array(select jsonb_array_elements_text(spec->side)) <> '{}'::jsonb
   then raise exception 'INVALID_COMPONENTS'; end if;
  for name in select jsonb_array_elements_text(spec->side) loop
   item:=inputs->side->name;
   if coalesce(item->>'amount','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
    or coalesce(item->>'base','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
    or coalesce(item->>'percent','') !~ '^[0-9]{1,3}([.][0-9]{1,6})?$'
    then raise exception 'MISSING_OR_INVALID_AMOUNT: %',name; end if;
   base:=(item->>'base')::numeric; rate:=(item->>'percent')::numeric; amount:=(item->>'amount')::numeric;
   if rate>100 or (rate=0)<>(base=0) or (amount>0 and rate>0) then raise exception 'INVALID_RATE_OR_DOUBLE_COUNT: %',name; end if;
   amount:=amount+round(base*rate/100,2);
   result:=result||jsonb_build_object(side||' · '||name,amount);
   if side='employee' then withheld:=withheld+amount; else contributions:=contributions+amount; end if;
  end loop;
 end loop;
 if withheld>gross then raise exception 'DEDUCTIONS_EXCEED_GROSS'; end if;
 return jsonb_build_object('gross',gross,'deductions',withheld,'net',gross-withheld,'employer',contributions,'components',result);
end $$;
revoke all on function business_access.assess_pay(text,jsonb),business_access.pay_components(text) from public,anon,authenticated;
create table business_access.monthly_assessments(
 workspace_id text not null, run_id uuid not null, employee_id uuid not null, country text not null,
 details jsonb not null, totals jsonb not null, author uuid not null, revision uuid not null default gen_random_uuid(),
 verified_by uuid, verified_at timestamptz, primary key(workspace_id,run_id,employee_id),
 foreign key(workspace_id,run_id) references public.workspace_hr_payroll_runs(workspace_id,id),
 foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id),
 check (verified_by is distinct from author)
);
revoke all on business_access.monthly_assessments from public,anon,authenticated;
alter table business_access.monthly_assessments enable row level security;

create function public.workspace_monthly_pay(w text, action text, args jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); cc text; curr text; spec jsonb; reviewer boolean; manager boolean;
 r public.workspace_hr_payroll_runs%rowtype; emp uuid:=(args->>'employee')::uuid; run_key uuid:=(args->>'run')::uuid;
 totals jsonb; period_start date; rec record; n int:=0;
begin
 if actor is null or not exists(select from public.profiles where id=actor and workspace_id=w)
 or not exists(select from public.workspace_members where workspace_id=w and user_id=actor and status='active')
 then raise exception 'WORKSPACE_ACCESS_DENIED'; end if;
 manager:=coalesce(business_access.hr_permission(w,'hr.manage'),false);
 reviewer:=coalesce(business_access.hr_permission(w,'hr.rules') and public.has_ws_role(w,array['accountant'::public.app_role]),false);
 if not (manager or reviewer) then raise exception 'HR_PERMISSION_REQUIRED'; end if;
 select country_code,currency_code into strict cc,curr from public.workspace_settings where workspace_id=w and business_os_hr_enabled;
 spec:=business_access.pay_components(cc);
 if spec is null or spec->>'currency' is distinct from curr then raise exception 'PAYROLL_MARKET_MISMATCH'; end if;
 if not coalesce(public.plan_feature_allowed(w,'payroll'),false) then raise exception 'PLAN_FEATURE_LOCKED|payroll'; end if;
 if action='list' then
  return spec||jsonb_build_object('manage',manager,'review',reviewer,'drafts',coalesce((
    select jsonb_agg(jsonb_build_object('name',e.name,'period',p.period,'revision',a.revision,
     'run',a.run_id,'employee',a.employee_id,'verified',a.verified_at,'details',a.details,'totals',a.totals))
    from business_access.monthly_assessments a join public.workspace_hr_payroll_runs p on p.id=a.run_id and p.workspace_id=w
    join public.workspace_hr_employees e on e.id=a.employee_id and e.workspace_id=w
    where a.workspace_id=w and a.country=cc and p.status='draft' and p.deleted_at is null),'[]'::jsonb));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':hr',0));
 if action='create' and manager then
  period_start:=(args->>'period')::date;
  if extract(day from period_start)<>1 or run_key is null then raise exception 'MONTH_REQUIRED'; end if;
  insert into public.workspace_hr_payroll_runs(id,workspace_id,country_code,period,expense_account,wages_account,statutory_account,created_by)
   values(run_key,w,cc,period_start,(args->>'expense_account')::uuid,(args->>'wages_account')::uuid,(args->>'statutory_account')::uuid,actor);
 else
  select * into strict r from public.workspace_hr_payroll_runs where workspace_id=w and id=run_key and country_code=cc and deleted_at is null for update;
  if r.status<>'draft' then raise exception 'DRAFT_REQUIRED'; end if;
  if action='save' and manager then
   if not exists(select 1 from public.workspace_hr_employees where workspace_id=w and country_code=cc and id=emp and deleted_at is null
    and employment_type<>'contractor' and (termination_date>=r.period or (termination_date is null and employment_status<>'terminated'))
    and (hire_date is null or hire_date<r.period+interval '1 month')) then raise exception 'EMPLOYEE_NOT_ELIGIBLE'; end if;
   totals:=business_access.assess_pay(cc,args->'details');
   insert into business_access.monthly_assessments(workspace_id,run_id,employee_id,country,details,totals,author)
    values(w,run_key,emp,cc,args->'details',totals,actor)
    on conflict(workspace_id,run_id,employee_id) do update set details=excluded.details,totals=excluded.totals,
     author=actor,revision=gen_random_uuid(),verified_by=null,verified_at=null;
  elsif action='verify' and reviewer then
   update business_access.monthly_assessments set verified_by=actor,verified_at=now()
    where workspace_id=w and run_id=run_key and employee_id=emp and country=cc and author<>actor
     and revision=(args->>'revision')::uuid and verified_at is null;
   if not found then raise exception 'REVIEW_CHANGED_OR_UNAUTHORIZED'; end if;
  elsif action='calculate' and manager then
   for rec in select e.id,a.totals,a.verified_at,a.revision from public.workspace_hr_employees e
     left join business_access.monthly_assessments a on a.employee_id=e.id and a.run_id=run_key and a.workspace_id=w and a.country=cc
     where e.workspace_id=w and e.country_code=cc and e.deleted_at is null and e.employment_type<>'contractor'
     and (e.termination_date>=r.period or (e.termination_date is null and e.employment_status<>'terminated'))
     and (e.hire_date is null or e.hire_date<r.period+interval '1 month') for share of e loop
    if rec.verified_at is null then raise exception 'EVERY_EMPLOYEE_REQUIRES_ACCOUNTANT_REVIEW'; end if;
    insert into public.workspace_hr_payslips(workspace_id,country_code,employee_id,run_id,gross,deductions,employer_cost,net,breakdown,created_by)
     values(w,cc,rec.id,run_key,(rec.totals->>'gross')::numeric,(rec.totals->>'deductions')::numeric,
      (rec.totals->>'employer')::numeric,(rec.totals->>'net')::numeric,rec.totals->'components',actor);
    n:=n+1;
   end loop;
   if n=0 then raise exception 'NO_ELIGIBLE_EMPLOYEES'; end if;
   update public.workspace_hr_payroll_runs set status='review',updated_at=now() where id=run_key and workspace_id=w;
  else raise exception 'PAYROLL_ACTION_DENIED'; end if;
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.monthly.'||action,'hr_command',run_key::text,gen_random_uuid(),jsonb_build_object('country',cc,'employee',emp,'count',n));
 return jsonb_build_object('ok',true,'count',n,'totals',totals);
end $$;
revoke all on function public.workspace_monthly_pay(text,text,jsonb) from public,anon;
grant execute on function public.workspace_monthly_pay(text,text,jsonb) to authenticated;

-- Protect the existing approval, publishing and journal workflow after downgrade.
create function business_access.check_payroll_write() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if public.plivex_plans_v2_enabled() and (not coalesce(public.plan_feature_allowed(new.workspace_id,'payroll'),false)
  or not exists(select 1 from public.workspace_settings where workspace_id=new.workspace_id and country_code=new.country_code))
 then raise exception 'PAYROLL_ACCESS_REQUIRED'; end if;
 return new;
end $$;
revoke all on function business_access.check_payroll_write() from public,anon,authenticated;
create trigger payroll_check_run before insert or update on public.workspace_hr_payroll_runs
 for each row execute function business_access.check_payroll_write();
create trigger payroll_check_slip before insert or update on public.workspace_hr_payslips
 for each row execute function business_access.check_payroll_write();
