-- Synthetic arithmetic only. Never use these example rates for filing.
begin;
do $$
declare approval uuid; decision jsonb; w text; admin_id uuid; reviewer uuid; person uuid; rule_id uuid; kind text;
 qa_run uuid:=gen_random_uuid(); request_id uuid:=gen_random_uuid(); expense uuid; debts uuid[]; n integer; total numeric;
begin
 if current_database()<>'plivex_migration_replay' then raise exception 'isolated DB required'; end if;
 select p.workspace_id,u.id into strict w,admin_id from public.profiles p join auth.users u on p.id=u.id where u.email='shop-ae-01@example.test';
 select u.id into strict reviewer from auth.users u join public.workspace_members m on m.user_id=u.id where m.workspace_id=w and m.role='accountant' and m.status='active' and u.email='accountant-ae-01@example.test';
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select id into strict expense from public.accounting_accounts where workspace_id=w and is_active and account_type='expense' order by id limit 1;
 select array_agg(id order by id) into debts from public.accounting_accounts where workspace_id=w and is_active and account_type='liability';
 if debts[2] is null then raise exception 'two liability accounts required'; end if;
 perform public.main_workspace_hr_uae_payroll_run_create(w,qa_run,jsonb_build_object('period','2026-11-01','expense_account',expense,'wages_account',debts[1],'statutory_account',debts[2]));
 begin
  perform public.main_workspace_hr_uae_payroll_calculate(w,request_id,jsonb_build_object('run',qa_run));
  raise exception 'incomplete profile accepted';
 exception when others then if sqlerrm <> 'uae_employee_profile_required' then raise; end if; end;
 -- The separate HR-only test employee joins after this payroll period.
 update public.workspace_hr_employees set hire_date='2026-12-01' where workspace_id=w and employee_code='STAFF-1';
 select employee_id into strict person from public.workspace_hr_uae_profiles where workspace_id=w and employee_code='QA-UAE';
 if not exists(select 1 from public.workspace_hr_employment_contracts where employee_id=person and deleted_at is null) then
 perform public.main_workspace_hr_command(w,'contract',gen_random_uuid(),jsonb_build_object('employee',person,'from','2026-01-01','to','2026-12-31')); end if;
 perform public.main_workspace_hr_uae_payroll_calculate(w,request_id,jsonb_build_object('run',qa_run));
 perform public.main_workspace_hr_uae_payroll_calculate(w,request_id,jsonb_build_object('run',qa_run));
 select count(*),sum(net) into n,total from public.workspace_hr_payslips where run_id=qa_run and published_at is null;
 if n<>1 or total<>6250 then raise exception 'UAE mismatch % %',n,total; end if;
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
