\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration coverage for Main Workspace accounting reports.
begin;

set session_replication_role = replica;
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
values ('88888888-8888-4888-8888-888888888888','accounting-reports-regression@example.test','{}'::jsonb,'{}'::jsonb)
on conflict(id) do nothing;
set session_replication_role = origin;

select set_config('request.jwt.claim.sub','88888888-8888-4888-8888-888888888888',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,email,full_name,role,workspace_id)
values ('88888888-8888-4888-8888-888888888888','accounting-reports-regression@example.test','Accounting Reports Regression','admin','workspace-accounting-reports-regression')
on conflict(id) do update set role='admin',workspace_id='workspace-accounting-reports-regression';
select set_config('request.jwt.claim.role','authenticated',true);

insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,workspace_type,created_by)
values ('workspace-accounting-reports-regression','IN','en-IN','INR','business','88888888-8888-4888-8888-888888888888')
on conflict(workspace_id) do nothing;

insert into public.accounting_accounts(
 id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active
) values
 ('88888888-8888-4888-8888-000000000001','workspace-accounting-reports-regression',gen_random_uuid(),'9710','Regression Cash','asset','debit',true),
 ('88888888-8888-4888-8888-000000000002','workspace-accounting-reports-regression',gen_random_uuid(),'9714','Regression Equity','equity','credit',true),
 ('88888888-8888-4888-8888-000000000003','workspace-accounting-reports-regression',gen_random_uuid(),'9711','Regression Revenue','revenue','credit',true),
 ('88888888-8888-4888-8888-000000000004','workspace-accounting-reports-regression',gen_random_uuid(),'9712','Regression Expense','expense','debit',true)
on conflict(id) do nothing;

do $$
declare
 v_workspace text:='workspace-accounting-reports-regression';
 v_cash uuid:='88888888-8888-4888-8888-000000000001';
 v_equity uuid:='88888888-8888-4888-8888-000000000002';
 v_revenue uuid:='88888888-8888-4888-8888-000000000003';
 v_expense uuid:='88888888-8888-4888-8888-000000000004';
 v_from date:=date_trunc('month',current_date)::date;
 v_to date:=current_date;
 v_result jsonb;
 v_tb jsonb;
 v_gl jsonb;
 v_fs jsonb;
 v_entry uuid;
begin
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_from,'Null currency must fail',null,
  jsonb_build_array(jsonb_build_object('account_id',v_cash,'debit',1,'credit',0),
                    jsonb_build_object('account_id',v_equity,'debit',0,'credit',1)),
  '88888888-8888-4888-8888-111111111115');
 if v_result->>'reason' is distinct from 'invalid_journal_entry' then
  raise exception 'Null journal currency must be rejected: %',v_result;
 end if;
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_from,'Null lines must fail','INR',
  null,'88888888-8888-4888-8888-111111111116');
 if v_result->>'reason' is distinct from 'invalid_journal_entry' then
  raise exception 'Null journal lines must be rejected: %',v_result;
 end if;

 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_from,'Object lines must fail','INR',
  jsonb_build_object('not','an array'),'88888888-8888-4888-8888-111111111117');
 if v_result->>'reason' is distinct from 'invalid_journal_entry' then
  raise exception 'Non-array journal lines must be rejected without raising a SQL error: %',v_result;
 end if;

 -- Prior-period opening balance.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_from-1,'Opening cash','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_cash,'debit',1000,'credit',0),
                    jsonb_build_object('account_id',v_equity,'debit',0,'credit',1000)),
  '88888888-8888-4888-8888-111111111111');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Opening journal create failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Opening journal post failed: %',v_result; end if;

 -- Current-period sale +200.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Cash sale','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_cash,'debit',200,'credit',0),
                    jsonb_build_object('account_id',v_revenue,'debit',0,'credit',200)),
  '88888888-8888-4888-8888-111111111112');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Sale journal create failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Sale journal post failed: %',v_result; end if;

 -- Current-period expense -50.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Cash expense','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_expense,'debit',50,'credit',0),
                    jsonb_build_object('account_id',v_cash,'debit',0,'credit',50)),
  '88888888-8888-4888-8888-111111111113');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Expense journal create failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Expense journal post failed: %',v_result; end if;

 -- Draft activity must not leak into any posted-only report.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Unposted sale draft','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_cash,'debit',500,'credit',0),
                    jsonb_build_object('account_id',v_revenue,'debit',0,'credit',500)),
  '88888888-8888-4888-8888-111111111114');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Draft journal create failed: %',v_result; end if;
 v_entry:=(v_result->>'entry_id')::uuid;

 v_tb:=public.main_workspace_trial_balance(v_workspace,v_to);
 if coalesce((v_tb->>'ok')::boolean,false) is not true
   or (v_tb->>'balanced')::boolean is not true
   or (v_tb->>'debit_total')::numeric<>1200
   or (v_tb->>'credit_total')::numeric<>1200 then
   raise exception 'Trial balance should include posted journals only and balance at 1200: %',v_tb;
 end if;

 v_gl:=public.main_workspace_general_ledger(v_workspace,'9710',v_from,v_to);
 if coalesce((v_gl->>'ok')::boolean,false) is not true
   or (v_gl->>'opening_balance')::numeric<>1000
   or jsonb_array_length(v_gl->'entries')<>2
   or (v_gl->'entries'->1->>'running_balance')::numeric<>1150 then
   raise exception 'General ledger opening/running balance mismatch: %',v_gl;
 end if;

 v_fs:=public.main_workspace_financial_statements(v_workspace,v_from,v_to);
 if coalesce((v_fs->>'ok')::boolean,false) is not true
   or (v_fs->'profit_loss'->>'income_total')::numeric<>200
   or (v_fs->'profit_loss'->>'expense_total')::numeric<>50
   or (v_fs->'profit_loss'->>'net_profit')::numeric<>150
   or (v_fs->'balance_sheet'->>'asset_total')::numeric<>1150
   or (v_fs->'balance_sheet'->>'unclosed_earnings')::numeric<>150
   or (v_fs->'balance_sheet'->>'balanced')::boolean is not true then
   raise exception 'Financial statements should reconcile posted balances and current earnings: %',v_fs;
 end if;

 if exists(
  select 1 from jsonb_array_elements(v_gl->'entries') as entries(entry)
  where entries.entry->>'entry_id'=v_entry::text
 ) then raise exception 'Draft journal appeared in the general ledger'; end if;
 if public.main_workspace_financial_statements('workspace-india-regression',v_from,v_to)->>'reason' is distinct from 'forbidden' then
  raise exception 'Cross-workspace financial statements must be denied';
 end if;
end;
$$;

select 'PASS Main Workspace trial balance, general ledger opening/running balances, P&L, balance sheet reconciliation and posted-only filtering';

rollback;
