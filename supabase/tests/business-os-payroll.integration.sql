\set ON_ERROR_STOP on
begin;

set local session_replication_role=replica;
insert into auth.users(id,email) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000002','business-task-staff@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000006','hr-colleague@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000004','hr-accountant@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000005','hr-staff@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000007','qa-uae-owner@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000008','qa-uae-creator@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000009','qa-uae-reviewer@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000010','qa-uae-approver@example.test')
on conflict(id) do nothing;
set local session_replication_role=origin;
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,role,workspace_id,email,full_name) values
 ('eeeeeeee-0000-4000-8000-000000000001','admin','qa-contracts','business-task-owner@example.test','Task owner'),
 ('eeeeeeee-0000-4000-8000-000000000002','admin','qa-contracts','business-task-staff@example.test','Task staff'),
 ('eeeeeeee-0000-4000-8000-000000000006','employee','qa-contracts','hr-colleague@example.test','Other employee'),
 ('eeeeeeee-0000-4000-8000-000000000004','accountant','qa-contracts','hr-accountant@example.test','QA Accountant'),
 ('eeeeeeee-0000-4000-8000-000000000005','employee','qa-contracts','hr-staff@example.test','QA Employee'),
 ('eeeeeeee-0000-4000-8000-000000000003','admin','qa-contract-other','business-task-outsider@example.test','Outside owner'),
 ('eeeeeeee-0000-4000-8000-000000000007','admin','qa-uae','qa-uae-owner@example.test','UAE QA owner'),
 ('eeeeeeee-0000-4000-8000-000000000008','accountant','qa-uae','qa-uae-creator@example.test','UAE QA rule creator'),
 ('eeeeeeee-0000-4000-8000-000000000009','accountant','qa-uae','qa-uae-reviewer@example.test','UAE QA reviewer'),
 ('eeeeeeee-0000-4000-8000-000000000010','admin','qa-uae','qa-uae-approver@example.test','UAE QA approver');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by) values
 ('qa-contracts','IN','en-IN','INR','eeeeeeee-0000-4000-8000-000000000001'),
 ('qa-contract-other','SG','en-SG','SGD','eeeeeeee-0000-4000-8000-000000000003'),
 ('qa-uae','AE','en-AE','AED','eeeeeeee-0000-4000-8000-000000000007');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test','qa-contracts','pro','pro','active',now()-interval '1 day',now()+interval '1 year'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test','qa-contract-other','pro','pro','active',now()-interval '1 day',now()+interval '1 year'),
 ('eeeeeeee-0000-4000-8000-000000000007','qa-uae-owner@example.test','qa-uae','pro','pro','active',now()-interval '1 day',now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 select workspace_id||id::text,workspace_id,id,case when workspace_id='qa-contracts'
   then 'eeeeeeee-0000-4000-8000-000000000001'::uuid else id end,email,full_name,role,'active'
 from public.profiles where workspace_id in ('qa-contracts','qa-contract-other') on conflict do nothing;
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status) values
 ('qa-uae-owner','qa-uae','eeeeeeee-0000-4000-8000-000000000007','eeeeeeee-0000-4000-8000-000000000007','qa-uae-owner@example.test','UAE QA owner','admin','active'),
 ('qa-uae-approver','qa-uae','eeeeeeee-0000-4000-8000-000000000010','eeeeeeee-0000-4000-8000-000000000007','qa-uae-approver@example.test','UAE QA approver','admin','active'),
 ('qa-uae-creator','qa-uae','eeeeeeee-0000-4000-8000-000000000008','eeeeeeee-0000-4000-8000-000000000007','qa-uae-creator@example.test','UAE QA rule creator','accountant','active'),
 ('qa-uae-reviewer','qa-uae','eeeeeeee-0000-4000-8000-000000000009','eeeeeeee-0000-4000-8000-000000000007','qa-uae-reviewer@example.test','UAE QA reviewer','accountant','active'),
 ('qa-uae-staff','qa-uae','eeeeeeee-0000-4000-8000-000000000005','eeeeeeee-0000-4000-8000-000000000007','hr-staff@example.test','QA Employee','employee','active')
on conflict do nothing;

insert into public.accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active) values
 ('44444444-0000-4000-8000-000000000001','qa-contracts',gen_random_uuid(),'9841','Payroll expense','expense','debit',true),
 ('44444444-0000-4000-8000-000000000002','qa-contracts',gen_random_uuid(),'9842','Wages payable','liability','credit',true),
 ('44444444-0000-4000-8000-000000000003','qa-contracts',gen_random_uuid(),'9843','Statutory payable','liability','credit',true),
 ('44444444-0000-4000-8000-000000000004','qa-uae',gen_random_uuid(),'9844','UAE payroll expense','expense','debit',true),
 ('44444444-0000-4000-8000-000000000005','qa-uae',gen_random_uuid(),'9845','UAE wages payable','liability','credit',true),
 ('44444444-0000-4000-8000-000000000006','qa-uae',gen_random_uuid(),'9846','UAE statutory payable','liability','credit',true);
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare w text:='qa-contracts'; actor uuid:=auth.uid(); emp uuid:=gen_random_uuid();rid uuid:=gen_random_uuid(); rule_id uuid; kind text; rule_input jsonb;
 acct text:='eeeeeeee-0000-4000-8000-000000000004'; staff text:='eeeeeeee-0000-4000-8000-000000000005';req jsonb;
 dept uuid:=gen_random_uuid(); non_login_emp uuid:=gen_random_uuid(); shift_id uuid:=gen_random_uuid(); leave_type_id uuid:=gen_random_uuid(); can_manage boolean; storage_visible integer; docs_visible integer; own_docs integer;
begin
 select public.main_workspace_hr_can_manage(w) into can_manage;
 if not can_manage then raise exception 'HR administrator permission was not detected'; end if;
 perform public.main_workspace_hr_command(w,'employee',emp,jsonb_build_object('user',staff,'name','QA Employee','state','KA'));
 perform public.main_workspace_hr_lifecycle_command(w,'department',dept,jsonb_build_object('name','QA Operations','code','OPS'));
 perform public.main_workspace_hr_lifecycle_command(w,'employee_profile',non_login_emp,
  jsonb_build_object('name','Independent Worker','state_code','KA','department_id',dept,'employment_type','contractor','employment_status','active'));
 if not exists(select 1 from public.workspace_hr_employees where workspace_id=w and id=non_login_emp and user_id is null and department_id=dept)
  then raise exception 'non-login employee profile was not created'; end if;
 perform public.main_workspace_hr_lifecycle_command(w,'employee_update',gen_random_uuid(),
  jsonb_build_object('employee_id',non_login_emp,'user_id','eeeeeeee-0000-4000-8000-000000000006'));
 if not exists(select 1 from public.workspace_hr_employees where workspace_id=w and id=non_login_emp and user_id='eeeeeeee-0000-4000-8000-000000000006')
  then raise exception 'employee login linking failed'; end if;
 perform public.main_workspace_hr_lifecycle_command(w,'employee_update',gen_random_uuid(),
  jsonb_build_object('employee_id',non_login_emp,'user_id',''));
 if not exists(select 1 from public.workspace_hr_employees where workspace_id=w and id=non_login_emp and user_id is null)
  then raise exception 'employee login unlinking failed'; end if;
 insert into storage.objects(bucket_id,name,owner_id) values
  ('workspace-hr-documents',w||'/'||non_login_emp::text||'/private-non-login.pdf',actor),
  ('workspace-hr-documents',w||'/'||emp::text||'/private-linked.pdf',actor);
 perform public.main_workspace_hr_lifecycle_command(w,'document',gen_random_uuid(),
  jsonb_build_object('employee_id',non_login_emp,'document_type','contract','title','Non-login private document','storage_path',w||'/'||non_login_emp::text||'/private-non-login.pdf'));
 perform public.main_workspace_hr_lifecycle_command(w,'document',gen_random_uuid(),
  jsonb_build_object('employee_id',emp,'document_type','contract','title','Linked private document','storage_path',w||'/'||emp::text||'/private-linked.pdf'));
 perform public.main_workspace_hr_lifecycle_command(w,'shift',shift_id,
  jsonb_build_object('name','QA Day Shift','starts_at','09:00','ends_at','17:00','timezone','Asia/Kolkata','break_minutes',30,'days_of_week','0,1,2,3,4,5,6'));
 perform public.main_workspace_hr_lifecycle_command(w,'shift_assign',gen_random_uuid(),
  jsonb_build_object('employee_id',non_login_emp,'shift_id',shift_id,'starts_on',(current_date-100)::text,'ends_on',(current_date+100)::text));
 perform public.main_workspace_hr_lifecycle_command(w,'shift_assign',gen_random_uuid(),
  jsonb_build_object('employee_id',emp,'shift_id',shift_id,'starts_on',(current_date-1)::text,'ends_on',(current_date+1)::text));
 begin
  perform public.main_workspace_hr_lifecycle_command(w,'shift_assign',gen_random_uuid(),
   jsonb_build_object('employee_id',non_login_emp,'shift_id',shift_id,'starts_on',current_date::text,'ends_on',(current_date+100)::text));
  raise exception 'overlapping shift assignment was accepted';
 exception when raise_exception then
  if sqlerrm<>'overlapping_shift_assignment' then raise; end if;
 end;
 perform public.main_workspace_hr_command(w,'leave_type',leave_type_id,jsonb_build_object('name','QA Annual Leave'));
 perform public.main_workspace_hr_lifecycle_command(w,'leave_request',gen_random_uuid(),
  jsonb_build_object('employee_id',non_login_emp,'leave_type_id',leave_type_id,'starts_on','2026-04-01','ends_on','2026-04-03'));
 perform set_config('request.jwt.claim.sub',staff,true);
 if public.main_workspace_hr_can_manage(w) then raise exception 'non-HR employee received HR manage permission'; end if;
 if not business_access.hr_employee_document_access(w||'/'||emp::text||'/private-linked.pdf')
  or business_access.hr_employee_document_access(w||'/'||non_login_emp::text||'/private-non-login.pdf') then
  raise exception 'employee document access helper violated employee ownership';
 end if;
 select count(*) into storage_visible from storage.objects where bucket_id='workspace-hr-documents';
 select count(*) into docs_visible from public.workspace_hr_employee_documents where workspace_id=w;
 select count(*) into own_docs from public.workspace_hr_employee_documents where workspace_id=w and employee_id=emp;
 if storage_visible<>1 then
  raise exception 'employee document visibility mismatch: storage %, metadata %, own metadata %, manager %',
   storage_visible,docs_visible,own_docs,public.main_workspace_hr_can_manage(w);
 end if;
 begin
  perform public.main_workspace_hr_lifecycle_command(w,'department',gen_random_uuid(),jsonb_build_object('name','Staff Must Not Create Departments'));
  raise exception 'non-HR employee was allowed to run an HR lifecycle command';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.workspace_hr_departments(workspace_id,name,created_by)
   values(w,'Direct Write Must Be Denied',staff::uuid);
  raise exception 'authenticated user was allowed to write directly to HR tables';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 begin
  perform public.main_workspace_hr_lifecycle_command(w,'leave_request',gen_random_uuid(),
   jsonb_build_object('employee_id',non_login_emp,'leave_type_id',leave_type_id,'starts_on','2026-04-02','ends_on','2026-04-04'));
  raise exception 'overlapping leave request was accepted';
 exception when raise_exception then
  if sqlerrm<>'overlapping_leave_request' then raise; end if;
 end;
 perform public.main_workspace_hr_command(w,'contract',gen_random_uuid(),
  jsonb_build_object('employee',non_login_emp,'from',(current_date-50)::text));
 perform public.main_workspace_hr_lifecycle_command(w,'attendance_record',gen_random_uuid(),
  jsonb_build_object('employee_id',non_login_emp,'checked_in',(now()-interval '4 hours')::text,'checked_out',now()::text));
 if not exists(select 1 from public.workspace_hr_attendance where workspace_id=w and employee_id=non_login_emp and checked_out is not null and shift_assignment_id is not null)
  then raise exception 'manual attendance for non-login employee was not recorded against assigned shift'; end if;
 perform public.main_workspace_hr_lifecycle_command(w,'employee_terminate',gen_random_uuid(),
  jsonb_build_object('employee_id',non_login_emp,'termination_date',current_date::text));
 if not exists(select 1 from public.workspace_hr_employees where workspace_id=w and id=non_login_emp and employment_status='terminated' and termination_date=current_date)
  or not exists(select 1 from public.workspace_hr_employment_contracts where workspace_id=w and employee_id=non_login_emp and ends_on=current_date and deleted_at is null)
  or not exists(select 1 from public.workspace_hr_shift_assignments where workspace_id=w and employee_id=non_login_emp and ends_on=current_date and deleted_at is null)
  then raise exception 'employee termination did not close active contract and shift assignment'; end if;
 begin
  perform public.main_workspace_hr_lifecycle_command(w,'shift_assign',gen_random_uuid(),
   jsonb_build_object('employee_id',non_login_emp,'shift_id',shift_id,'starts_on',(current_date+1)::text,'ends_on',(current_date+2)::text));
  raise exception 'terminated employee was allowed a new shift assignment';
 exception when raise_exception then
  if sqlerrm<>'employee_or_active_shift_required' then raise; end if;
 end;
 begin
  perform public.main_workspace_hr_lifecycle_command(w,'leave_request',gen_random_uuid(),
   jsonb_build_object('employee_id',non_login_emp,'leave_type_id',leave_type_id,'starts_on',(current_date+1)::text,'ends_on',(current_date+2)::text));
  raise exception 'terminated employee was allowed a new leave request';
 exception when raise_exception then
  if sqlerrm<>'employee_or_leave_type_required' then raise; end if;
 end;
 begin
  perform public.main_workspace_hr_lifecycle_command(w,'attendance_record',gen_random_uuid(),
   jsonb_build_object('employee_id',non_login_emp,'checked_in',now()::text));
  raise exception 'terminated employee was allowed to record attendance';
 exception when raise_exception then
  if sqlerrm<>'hr_employee_not_active' then raise; end if;
 end;
 perform public.main_workspace_hr_command(w,'contract',gen_random_uuid(),jsonb_build_object('employee',emp,'from','2026-01-01'));
 perform public.main_workspace_hr_command(w,'salary',gen_random_uuid(),jsonb_build_object('employee',emp,'from','2026-01-01','gross',1000,'pf_base',400,'esi_base',500));
 perform public.main_workspace_hr_command(w,'run',rid,'{"period":"2026-01-01","expense_account":"44444444-0000-4000-8000-000000000001","wages_account":"44444444-0000-4000-8000-000000000002","statutory_account":"44444444-0000-4000-8000-000000000003"}');
 begin
  perform public.main_workspace_hr_command(w,'calculate',gen_random_uuid(),jsonb_build_object('run',rid));raise exception 'Missing rules allowed';
 exception when no_data_found then null;end;
 foreach kind in array array['PF','ESI','PT','TDS'] loop
  rule_id:=gen_random_uuid();rule_input:=jsonb_build_object('kind',kind,'state',case when kind='PT' then 'KA' else '*' end,
   'from','2026-01-01','to','2026-12-31','employee_rate',0,'employer_rate',0,'fixed',1,'floor',0,'evidence','Synthetic QA amounts only');
  if kind='TDS' then rule_input:=rule_input||jsonb_build_object('employee',emp);end if;
  perform public.main_workspace_hr_command(w,'rule',rule_id,rule_input);
  perform set_config('request.jwt.claim.sub',acct,true);
  perform public.main_workspace_hr_command(w,'verify_rule',gen_random_uuid(),jsonb_build_object('id',rule_id));
  if exists(select id from public.workspace_hr_salary_structures where employee_id=emp) then raise exception 'reviewer can read salary';end if;
  perform set_config('request.jwt.claim.sub',actor::text,true);
 end loop;
 perform public.main_workspace_hr_command(w,'calculate',gen_random_uuid(),jsonb_build_object('run',rid));
 if not exists(select id from public.workspace_hr_payslips where run_id=rid and net=996 and gross=1000) then raise exception 'incorrect breakdown';end if;
 perform set_config('request.jwt.claim.sub',staff,true);
 if exists(select id from public.workspace_hr_payslips where run_id=rid) then raise exception 'draft payslip exposed';end if;
 perform public.main_workspace_hr_command(w,'check_in',gen_random_uuid(),'{}');
 if not exists(select 1 from public.workspace_hr_attendance where workspace_id=w and employee_id=emp and shift_assignment_id is not null)
  then raise exception 'attendance check-in was not linked to the active shift'; end if;
 perform public.main_workspace_hr_command(w,'check_out',gen_random_uuid(),'{}');
 perform set_config('request.jwt.claim.sub',actor::text,true);
 req:=public.main_workspace_hr_command(w,'request',gen_random_uuid(),jsonb_build_object('run',rid));
 perform set_config('test.payroll_approval',req->>'request_id',true);perform set_config('test.payroll_run',rid::text,true);
end; $$;
reset role;
do $$begin
 if public.main_workspace_decide_approval_v2('qa-contracts','eeeeeeee-0000-4000-8000-000000000002',current_setting('test.payroll_approval')::uuid,'approve','QA reviewed')->>'ok' is distinct from 'true' then raise exception 'approval failed';end if;
end; $$;
set local role authenticated;
do $$
declare rid uuid:=current_setting('test.payroll_run')::uuid; k uuid:=gen_random_uuid(); w text:='qa-contracts';
begin
 perform public.main_workspace_hr_command(w,'finalize',k,jsonb_build_object('run',rid));
 perform public.main_workspace_hr_command(w,'finalize',k,jsonb_build_object('run',rid));
 if not exists(select id from public.workspace_hr_payroll_runs where id=rid and status='finalized' and journal_id is not null) then raise exception 'journal missing';end if;
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000005',true);
 if not exists(select id from public.workspace_hr_payslips where run_id=rid and net=996) then raise exception 'employee payslip missing';end if;
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000006',true);
 if exists(select net from public.workspace_hr_payslips where run_id=rid) or exists(select monthly_gross from public.workspace_hr_salary_structures where workspace_id=w) then raise exception 'colleague saw salary';end if;
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000003',true);
 if exists(select id from public.workspace_hr_payslips where run_id=rid) then raise exception 'outside workspace salary exposed';end if;
end; $$;
reset role;
do $immutable$
begin
 begin
  update public.workspace_hr_payslips set net=0 where run_id=current_setting('test.payroll_run')::uuid;
  raise exception 'final payslip was editable';
 exception when raise_exception then
  if sqlerrm<>'finalized_payroll_is_immutable' then raise; end if;
 end;
end; $immutable$;
reset role;
set local role authenticated;
do $uae_test$
declare
 w text:='qa-uae'; owner_id uuid:='eeeeeeee-0000-4000-8000-000000000007';
 approver_id uuid:='eeeeeeee-0000-4000-8000-000000000010';
 accountant_id uuid:='eeeeeeee-0000-4000-8000-000000000008';
 reviewer_id uuid:='eeeeeeee-0000-4000-8000-000000000009';
 staff_id uuid:='eeeeeeee-0000-4000-8000-000000000005';
 colleague_id uuid:='eeeeeeee-0000-4000-8000-000000000009';
 expat_id uuid:=gen_random_uuid(); national_id uuid:=gen_random_uuid();
 v_run_id uuid:=gen_random_uuid(); provider_id uuid:=gen_random_uuid(); rule_id uuid:=gen_random_uuid();
 pay_item_id uuid:=gen_random_uuid();
 request_result jsonb; result jsonb; batch_result jsonb; review_queue jsonb;
begin
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.main_workspace_hr_uae_employee_create(w,expat_id,jsonb_build_object(
  'name','QA UAE Expat','employee_code','UAE-EXP-001','employment_framework','mohre_mainland',
  'worker_category','expatriate','contract_type','full_time','hire_date','2026-01-01',
  'basic_salary',10000,'housing_allowance',1000));
 perform public.main_workspace_hr_uae_employee_create(w,national_id,jsonb_build_object(
  'name','QA UAE National','employee_code','UAE-NAT-001','employment_framework','mohre_mainland',
  'worker_category','uae_national','contract_type','full_time','hire_date','2026-01-01',
  'basic_salary',10000));
 perform public.main_workspace_hr_lifecycle_command(w,'employee_update',gen_random_uuid(),
  jsonb_build_object('employee_id',expat_id,'user_id',staff_id));
 perform public.main_workspace_hr_command(w,'contract',gen_random_uuid(),
  jsonb_build_object('employee',expat_id,'from','2026-01-01','to','2026-12-31'));
 perform public.main_workspace_hr_command(w,'contract',gen_random_uuid(),
  jsonb_build_object('employee',national_id,'from','2026-01-01','to','2026-12-31'));
 perform public.main_workspace_hr_uae_pension_profile_set(w,gen_random_uuid(),jsonb_build_object(
  'employee_id',national_id,'pension_scheme','gpssa_federal','pension_law_code','federal_law_57_2023',
  'pension_first_insured_date','2024-01-01','pension_registration_status','registered','pension_employment_sector','private'));
 result:=public.main_workspace_hr_uae_pay_item_create(w,pay_item_id,jsonb_build_object(
  'employee_id',expat_id,'effective_from','2026-01-15','effective_to','2026-01-15',
  'item_type','earning','code','QA_OVERTIME','amount',500,'taxable_or_wage_treatment','requires_review'));
 result:=public.main_workspace_hr_uae_pay_item_create(w,pay_item_id,jsonb_build_object(
  'employee_id',expat_id,'effective_from','2026-01-15','effective_to','2026-01-15',
  'item_type','earning','code','QA_OVERTIME','amount',500,'taxable_or_wage_treatment','requires_review'));
 if result->>'replayed'<>'true' then raise exception 'UAE pay item retry was not idempotent'; end if;
 perform public.main_workspace_hr_uae_pay_item_create(w,gen_random_uuid(),jsonb_build_object(
  'employee_id',expat_id,'effective_from','2026-01-15','effective_to','2026-01-15',
  'item_type','deduction','code','QA_ADVANCE','amount',100,'taxable_or_wage_treatment','requires_review'));
 perform public.main_workspace_hr_uae_payroll_run_create(w,v_run_id,jsonb_build_object(
  'period','2026-01-01','expense_account','44444444-0000-4000-8000-000000000004',
  'wages_account','44444444-0000-4000-8000-000000000005',
  'statutory_account','44444444-0000-4000-8000-000000000006'));
 begin
  perform public.main_workspace_hr_uae_payroll_calculate(w,gen_random_uuid(),jsonb_build_object('run',v_run_id));
  raise exception 'UAE payroll accepted a national employee without a verified pension rule';
 exception when raise_exception then
  if sqlerrm not like 'verified_pension_rule_required_for_employee%' then raise; end if;
 end;
 perform set_config('request.jwt.claim.sub',accountant_id::text,true);
 perform public.main_workspace_hr_uae_pension_rule_create(w,rule_id,jsonb_build_object(
  'scheme','gpssa_federal','law_code','federal_law_57_2023','worker_category','uae_national',
  'employment_sector','private','first_insured_from','2020-01-01','employee_rate',0.05,'employer_rate',0.10,
  'government_rate',0,'salary_basis','basic_only','effective_from','2026-01-01','source_title','Synthetic QA pension source',
  'source_url','https://example.test/qa-pension-law','source_checked_at',now()::text));
 perform set_config('request.jwt.claim.sub',reviewer_id::text,true);
 perform public.main_workspace_hr_uae_statutory_rule_verify(w,gen_random_uuid(),jsonb_build_object('rule_id',rule_id));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 result:=public.main_workspace_hr_uae_payroll_calculate(w,gen_random_uuid(),jsonb_build_object('run',v_run_id));
 if result->>'status'<>'review' or result->>'employee_count'<>'2' then
  raise exception 'UAE payroll calculation did not include both eligible employees: %',result;
 end if;
 if not exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id
   and employee_id=expat_id and gross=11500 and deductions=100 and net=11400 and employer_cost=0)
  or not exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id
   and employee_id=national_id and gross=10000 and deductions=500 and net=9500 and employer_cost=1000) then
  raise exception 'UAE payroll pay item or verified pension calculation is incorrect';
 end if;
 request_result:=public.main_workspace_hr_command(w,'request',gen_random_uuid(),jsonb_build_object('run',v_run_id));
 perform set_config('test.uae_approval',request_result->>'request_id',true);
 perform set_config('test.uae_run',v_run_id::text,true);
 perform set_config('test.uae_expat',expat_id::text,true);
 perform set_config('test.uae_national',national_id::text,true);
 if not exists(select 1 from public.workspace_hr_payroll_runs where workspace_id=w and id=v_run_id and status='finalized' and journal_id is not null)
  or not exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id and published_at is not null) then
  raise exception 'UAE payroll did not finalize, post accounting, and publish payslips';
 end if;
 perform public.main_workspace_hr_uae_wps_provider_create(w,provider_id,jsonb_build_object(
  'provider_code','qa_bank','provider_name','QA Bank','integration_mode','sif_file'));
 perform set_config('request.jwt.claim.sub',reviewer_id::text,true);
 perform public.main_workspace_hr_uae_wps_provider_verify(w,provider_id,jsonb_build_object(
  'provider_spec_version','qa-v1','provider_spec_source_url','https://example.test/qa-provider-spec',
  'review_note','Independent QA specification review'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.main_workspace_hr_uae_payout_ref_set(w,gen_random_uuid(),jsonb_build_object(
  'employee_id',expat_id,'provider_code','qa_bank','provider_employee_ref','QA-EXP-001','account_last4','1234'));
 perform public.main_workspace_hr_uae_payout_ref_set(w,gen_random_uuid(),jsonb_build_object(
  'employee_id',national_id,'provider_code','qa_bank','provider_employee_ref','QA-NAT-001','account_last4','5678'));
 perform set_config('request.jwt.claim.sub',reviewer_id::text,true);
 perform public.main_workspace_hr_uae_payout_ref_verify(w,gen_random_uuid(),jsonb_build_object('employee_id',expat_id,'provider_code','qa_bank'));
 perform public.main_workspace_hr_uae_payout_ref_verify(w,gen_random_uuid(),jsonb_build_object('employee_id',national_id,'provider_code','qa_bank'));
 if not public.main_workspace_hr_can_review(w) then raise exception 'HR rule reviewer permission check failed'; end if;
 review_queue:=public.main_workspace_hr_uae_review_queue(w);
 if jsonb_array_length(review_queue->'providers')<>1 or jsonb_array_length(review_queue->'payout_refs')<>2
  or review_queue::text like '%credential_secret_ref%' or review_queue::text like '%provider_employee_ref%' then
  raise exception 'UAE compliance review queue exposed an invalid or over-broad data set: %',review_queue;
 end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 batch_result:=public.main_workspace_hr_uae_wps_batch_prepare(w,gen_random_uuid(),jsonb_build_object(
  'payroll_run_id',v_run_id,'provider_code','qa_bank'));
 if batch_result->>'status'<>'awaiting_provider_activation' then
  raise exception 'WPS metadata must not claim readiness before provider activation: %',batch_result;
 end if;
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 if not exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id and employee_id=expat_id)
  then raise exception 'linked employee cannot read their own published payslip'; end if;
 perform set_config('request.jwt.claim.sub',colleague_id::text,true);
 if exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id)
  then raise exception 'colleague can read another employee payslip'; end if;
end; $uae_test$;
reset role;
do $uae_approval$
declare approver_id uuid:='eeeeeeee-0000-4000-8000-000000000010';
begin
 if public.main_workspace_decide_approval_v2('qa-uae',approver_id,current_setting('test.uae_approval')::uuid,'approve','UAE QA approval')->>'ok' is distinct from 'true' then
  raise exception 'UAE payroll approval failed';
 end if;
end; $uae_approval$;
set local role authenticated;
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000007',true);
do $uae_finalize$
declare
 w text:='qa-uae'; owner_id uuid:='eeeeeeee-0000-4000-8000-000000000007';
 reviewer_id uuid:='eeeeeeee-0000-4000-8000-000000000009';
 staff_id uuid:='eeeeeeee-0000-4000-8000-000000000005';
 colleague_id uuid:='eeeeeeee-0000-4000-8000-000000000009';
 expat_id uuid:=current_setting('test.uae_expat')::uuid;
 national_id uuid:=current_setting('test.uae_national')::uuid;
 v_run_id uuid:=current_setting('test.uae_run')::uuid;
 provider_id uuid:=gen_random_uuid(); batch_result jsonb; review_queue jsonb;
begin
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.main_workspace_hr_command(w,'finalize',gen_random_uuid(),jsonb_build_object('run',v_run_id));
 if not exists(select 1 from public.workspace_hr_payroll_runs where workspace_id=w and id=v_run_id and status='finalized' and journal_id is not null)
  or not exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id and published_at is not null) then
  raise exception 'UAE payroll did not finalize, post accounting, and publish payslips';
 end if;
 perform public.main_workspace_hr_uae_wps_provider_create(w,provider_id,jsonb_build_object(
  'provider_code','qa_bank','provider_name','QA Bank','integration_mode','sif_file'));
 perform set_config('request.jwt.claim.sub',reviewer_id::text,true);
 perform public.main_workspace_hr_uae_wps_provider_verify(w,provider_id,jsonb_build_object(
  'provider_spec_version','qa-v1','provider_spec_source_url','https://example.test/qa-provider-spec',
  'review_note','Independent QA specification review'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.main_workspace_hr_uae_payout_ref_set(w,gen_random_uuid(),jsonb_build_object(
  'employee_id',expat_id,'provider_code','qa_bank','provider_employee_ref','QA-EXP-001','account_last4','1234'));
 perform public.main_workspace_hr_uae_payout_ref_set(w,gen_random_uuid(),jsonb_build_object(
  'employee_id',national_id,'provider_code','qa_bank','provider_employee_ref','QA-NAT-001','account_last4','5678'));
 perform set_config('request.jwt.claim.sub',reviewer_id::text,true);
 perform public.main_workspace_hr_uae_payout_ref_verify(w,gen_random_uuid(),jsonb_build_object('employee_id',expat_id,'provider_code','qa_bank'));
 perform public.main_workspace_hr_uae_payout_ref_verify(w,gen_random_uuid(),jsonb_build_object('employee_id',national_id,'provider_code','qa_bank'));
 if not public.main_workspace_hr_can_review(w) then raise exception 'HR rule reviewer permission check failed'; end if;
 review_queue:=public.main_workspace_hr_uae_review_queue(w);
 if jsonb_array_length(review_queue->'providers')<>1 or jsonb_array_length(review_queue->'payout_refs')<>2
  or review_queue::text like '%credential_secret_ref%' or review_queue::text like '%provider_employee_ref%' then
  raise exception 'UAE compliance review queue exposed an invalid or over-broad data set: %',review_queue;
 end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 batch_result:=public.main_workspace_hr_uae_wps_batch_prepare(w,gen_random_uuid(),jsonb_build_object(
  'payroll_run_id',v_run_id,'provider_code','qa_bank'));
 if batch_result->>'status'<>'awaiting_provider_activation' then
  raise exception 'WPS metadata must not claim readiness before provider activation: %',batch_result;
 end if;
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 if not exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id and employee_id=expat_id)
  then raise exception 'linked employee cannot read their own published payslip'; end if;
 perform set_config('request.jwt.claim.sub',colleague_id::text,true);
 if exists(select 1 from public.workspace_hr_payslips p where p.workspace_id=w and p.run_id=v_run_id)
  then raise exception 'colleague can read another employee payslip'; end if;
end; $uae_finalize$;
reset role;
do $uae_currency$
begin
 begin
  update public.workspace_settings set currency_code='USD' where workspace_id='qa-uae';
  raise exception 'UAE payroll workspace currency was changed after payroll history existed';
 exception when raise_exception then
  if sqlerrm<>'uae_payroll_currency_locked_by_history' then raise; end if;
 end;
end; $uae_currency$;
rollback;
