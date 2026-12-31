-- Synthetic arithmetic only. Never use these example rates for filing.
begin;
do $$
declare approval uuid; decision jsonb; w text; admin_id uuid; reviewer uuid; person uuid; rule_id uuid; kind text;
 qa_run uuid:=gen_random_uuid(); request_id uuid:=gen_random_uuid(); expense uuid; debts uuid[]; n integer; total numeric;
begin
 if current_database()<>'plivex_migration_replay' then raise exception 'isolated DB required'; end if;
 select p.workspace_id,u.id into strict w,admin_id from public.profiles p join auth.users u on p.id=u.id where u.email='shop-in-01@example.test';
 select u.id into strict reviewer from auth.users u join public.workspace_members m on m.user_id=u.id where m.workspace_id=w and m.role='accountant' and m.status='active' and u.email='accountant-in-01@example.test';
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select id into strict expense from public.accounting_accounts where workspace_id=w and is_active and account_type='expense' order by id limit 1;
 select array_agg(id order by id) into debts from public.accounting_accounts where workspace_id=w and is_active and account_type='liability';
 if debts[2] is null then raise exception 'two liability accounts required'; end if;
 for person in select id from public.workspace_hr_employees where workspace_id=w and deleted_at is null and employee_code like 'STAFF-%' loop
  if not exists(select 1 from public.workspace_hr_employment_contracts where workspace_id=w and employee_id=person and deleted_at is null) then
   perform public.main_workspace_hr_command(w,'contract',gen_random_uuid(),jsonb_build_object('employee',person,'from','2026-01-01','to','2026-12-31'));
  end if;
  if not exists(select 1 from public.workspace_hr_salary_structures where workspace_id=w and employee_id=person and deleted_at is null) then
   perform public.main_workspace_hr_command(w,'salary',gen_random_uuid(),jsonb_build_object('employee',person,'from','2026-01-01','gross',50000,'pf_base',15000,'esi_base',0));
  end if;
 end loop;
 foreach kind in array array['PF','ESI','PT','TDS'] loop
  for person in select id from public.workspace_hr_employees where workspace_id=w and deleted_at is null and employee_code like 'STAFF-%' loop
   rule_id:=gen_random_uuid();
   perform public.main_workspace_hr_command(w,'rule',rule_id,jsonb_build_object('kind',kind,'employee',case when kind='TDS' then person end,'state','*','from','2026-01-01','to','2026-12-31','employee_rate',case when kind='PF' then 0.10 else 0 end,'employer_rate',case when kind='PF' then 0.05 else 0 end,'fixed',case kind when 'TDS' then 500 when 'PT' then 100 else 0 end,'floor',0,'evidence','QA only illustrative calculation'));
   perform set_config('request.jwt.claim.sub',reviewer::text,true);
   perform public.main_workspace_hr_command(w,'verify_rule',gen_random_uuid(),jsonb_build_object('id',rule_id));
   perform set_config('request.jwt.claim.sub',admin_id::text,true);
   exit when kind<>'TDS';
  end loop;
 end loop;
 perform public.main_workspace_hr_command(w,'run',qa_run,jsonb_build_object('period','2026-11-01','expense_account',expense,'wages_account',debts[1],'statutory_account',debts[2]));
 perform public.main_workspace_hr_command(w,'calculate',request_id,jsonb_build_object('run',qa_run));
 perform public.main_workspace_hr_command(w,'calculate',request_id,jsonb_build_object('run',qa_run));
 select count(distinct employee_id),sum(net) into n,total from public.workspace_hr_payslips where workspace_id=w and workspace_hr_payslips.run_id=qa_run and gross=50000 and deductions=2100 and employer_cost=750 and net=47900 and published_at is null;
 if n<>100 or total<>4790000 then raise exception 'incorrect payroll % %',n,total; end if;
 raise notice 'CALCULATED % employees',n;
 -- Provision a second synthetic admin in this rollback-only test.
 update public.workspace_members set role='admin' where workspace_id=w and user_id=reviewer;
 perform public.main_workspace_hr_command(w,'request',gen_random_uuid(),jsonb_build_object('run',qa_run));
 select approval_id into strict approval from public.workspace_hr_payroll_runs where id=qa_run;
 decision:=public.main_workspace_decide_approval_v2(w,admin_id,approval,'approve','QA');
 if decision->>'ok'='true' then raise exception 'self approval accepted'; end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 decision:=public.main_workspace_decide_approval_v2(w,reviewer,approval,'approve','QA');
 if decision->>'ok' is distinct from 'true' then raise exception 'review failed %',decision->>'reason'; end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform public.main_workspace_hr_command(w,'finalize',gen_random_uuid(),jsonb_build_object('run',qa_run));
 if not exists(select 1 from public.workspace_hr_payroll_runs r join public.journal_entries j on r.journal_id=j.id and r.workspace_id=j.workspace_id where r.id=qa_run and r.status='finalized' and j.status='posted') then raise exception 'posted entry missing'; end if;
 if (select count(*) from public.workspace_hr_payslips where run_id=qa_run and published_at is not null)<>n then raise exception 'published count mismatch'; end if;
 raise notice 'PUBLISHED % payslips and posted journal',n;
end $$;
rollback;
