\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration test. Run only after the complete candidate
-- migration replay. All rows are rolled back at the end.
begin;

set session_replication_role = replica;
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
values ('44444444-4444-4444-8444-444444444444','accounting-period-regression@example.test','{}'::jsonb,'{}'::jsonb)
on conflict(id) do nothing;
set session_replication_role = origin;

select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select set_config('request.jwt.claim.role','service_role',true);

insert into public.profiles(id,email,full_name,role,workspace_id)
values ('44444444-4444-4444-8444-444444444444','accounting-period-regression@example.test','Accounting Period Regression','admin','workspace-accounting-period-regression')
on conflict(id) do update set role='admin',workspace_id='workspace-accounting-period-regression';

select set_config('request.jwt.claim.role','authenticated',true);

insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
values ('workspace-accounting-period-regression','IN','en-IN','INR','44444444-4444-4444-8444-444444444444')
on conflict(workspace_id) do nothing;

select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select set_config('request.jwt.claim.role','authenticated',true);

insert into public.accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active)
values
 ('44444444-4444-4444-8444-000000000001','workspace-accounting-period-regression',gen_random_uuid(),'1000','Regression Cash','asset','debit',true),
 ('44444444-4444-4444-8444-000000000002','workspace-accounting-period-regression',gen_random_uuid(),'4000','Regression Revenue','revenue','credit',true);

do $$
declare
  v_user uuid := '44444444-4444-4444-8444-444444444444';
  v_workspace text := 'workspace-accounting-period-regression';
  v_cash uuid := '44444444-4444-4444-8444-000000000001';
  v_revenue uuid := '44444444-4444-4444-8444-000000000002';
  v_last_start date := date_trunc('month',current_date - interval '1 month')::date;
  v_last_end date := (date_trunc('month',current_date) - interval '1 day')::date;
  v_prior_start date := date_trunc('month',current_date - interval '2 months')::date;
  v_prior_end date := (date_trunc('month',current_date - interval '1 month') - interval '1 day')::date;
  v_test_start date := date_trunc('month',current_date - interval '3 months')::date;
  v_test_end date := (date_trunc('month',current_date - interval '2 months') - interval '1 day')::date;
  v_unbalanced_one uuid;
  v_unbalanced_two uuid;
  v_balanced uuid;
  v_draft uuid;
  v_journal_id uuid;
  v_report jsonb;
  v_journal_key uuid := '55555555-5555-4555-8555-555555555555';
  v_result jsonb;
  v_blocked boolean;
begin
  -- Two individually unbalanced posted journals offset each other at period
  -- level. Closing must reject them rather than trusting aggregate totals.
  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,status,idempotency_key,created_by)
  values(v_workspace,'REG-UNBALANCED-1',v_last_start+5,'Regression unbalanced journal 1','INR','draft',gen_random_uuid(),v_user)
  returning id into v_unbalanced_one;
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
  values(v_workspace,v_unbalanced_one,v_cash,100,0),(v_workspace,v_unbalanced_one,v_revenue,0,90);
  update public.journal_entries set status='posted',posted_by=v_user,posted_at=now() where id=v_unbalanced_one;

  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,status,idempotency_key,created_by)
  values(v_workspace,'REG-UNBALANCED-2',v_last_start+6,'Regression unbalanced journal 2','INR','draft',gen_random_uuid(),v_user)
  returning id into v_unbalanced_two;
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
  values(v_workspace,v_unbalanced_two,v_cash,90,0),(v_workspace,v_unbalanced_two,v_revenue,0,100);
  update public.journal_entries set status='posted',posted_by=v_user,posted_at=now() where id=v_unbalanced_two;

  v_result:=public.main_workspace_close_accounting_period(v_workspace,v_last_start,v_last_end,'Regression close');
  if v_result->>'reason' is distinct from 'posted_journal_unbalanced' then
    raise exception 'Expected individually unbalanced journals to block close, got %',v_result;
  end if;

  v_result:=public.main_workspace_close_accounting_period(
    v_workspace,date_trunc('month',current_date)::date,
    (date_trunc('month',current_date)+interval '1 month - 1 day')::date,'Current month regression'
  );
  if v_result->>'reason' is distinct from 'period_not_completed' then
    raise exception 'Expected current month close to be rejected, got %',v_result;
  end if;

  -- A fully balanced completed month closes successfully.
  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,status,idempotency_key,created_by)
  values(v_workspace,'REG-BALANCED-1',v_prior_start+5,'Regression balanced journal','INR','draft',gen_random_uuid(),v_user)
  returning id into v_balanced;
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
  values(v_workspace,v_balanced,v_cash,125,0),(v_workspace,v_balanced,v_revenue,0,125);
  update public.journal_entries set status='posted',posted_by=v_user,posted_at=now() where id=v_balanced;

  v_result:=public.main_workspace_close_accounting_period(v_workspace,v_prior_start,v_prior_end,'Balanced month regression');
  if coalesce((v_result->>'ok')::boolean,false) is not true or v_result->>'status' is distinct from 'closed' then
    raise exception 'Expected balanced completed month to close, got %',v_result;
  end if;

  v_blocked:=false;
  begin
    insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,status,idempotency_key,created_by)
    values(v_workspace,'REG-CLOSED-HEADER-API',v_prior_start+7,'Must be blocked after API close','INR','draft',gen_random_uuid(),v_user);
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'API-closed period accepted a new journal header'; end if;

  v_blocked:=false;
  begin
    insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
    values(v_workspace,v_balanced,v_cash,1,0);
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'API-closed period accepted an appended posted journal line'; end if;

  v_blocked:=false;
  begin
    update public.journal_entries set description='Mutated posted journal' where id=v_balanced;
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Posted journal header was mutable'; end if;

  v_result:=public.main_workspace_reopen_accounting_period(v_workspace,v_prior_start,'tiny');
  if v_result->>'reason' is distinct from 'reopen_reason_required' then
    raise exception 'Expected short reopen reason to be rejected, got %',v_result;
  end if;
  v_result:=public.main_workspace_reopen_accounting_period(v_workspace,v_prior_start,'Regression reopen after review');
  if coalesce((v_result->>'ok')::boolean,false) is not true or v_result->>'status' is distinct from 'reopened' then
    raise exception 'Expected valid admin reopen, got %',v_result;
  end if;
  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,status,idempotency_key,created_by)
  values(v_workspace,'REG-REOPENED-HEADER',v_prior_start+8,'Allowed after period reopen','INR','draft',gen_random_uuid(),v_user);

  v_result:=public.main_workspace_create_journal_entry(
    v_workspace,v_prior_start+9,'Wrong currency regression','USD',
    jsonb_build_array(
      jsonb_build_object('account_id',v_cash,'debit',20,'credit',0),
      jsonb_build_object('account_id',v_revenue,'debit',0,'credit',20)
    ),gen_random_uuid()
  );
  if v_result->>'reason' is distinct from 'currency_mismatch' then
    raise exception 'Expected journal currency mismatch to be rejected, got %',v_result;
  end if;

  v_result:=public.main_workspace_create_journal_entry(
    v_workspace,v_prior_start+9,'Idempotent journal regression','INR',
    jsonb_build_array(
      jsonb_build_object('account_id',v_cash,'debit',20,'credit',0),
      jsonb_build_object('account_id',v_revenue,'debit',0,'credit',20)
    ),v_journal_key
  );
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected base-currency journal draft to be created, got %',v_result;
  end if;
  v_journal_id:=(v_result->>'entry_id')::uuid;

  v_result:=public.main_workspace_create_journal_entry(
    v_workspace,v_prior_start+9,'Idempotent journal regression','INR',
    jsonb_build_array(
      jsonb_build_object('account_id',v_cash,'debit',20,'credit',0),
      jsonb_build_object('account_id',v_revenue,'debit',0,'credit',20)
    ),v_journal_key
  );
  if coalesce((v_result->>'duplicate')::boolean,false) is not true then
    raise exception 'Expected identical journal retry to be idempotent, got %',v_result;
  end if;

  v_result:=public.main_workspace_create_journal_entry(
    v_workspace,v_prior_start+9,'Different payload','INR',
    jsonb_build_array(
      jsonb_build_object('account_id',v_cash,'debit',20,'credit',0),
      jsonb_build_object('account_id',v_revenue,'debit',0,'credit',20)
    ),v_journal_key
  );
  if v_result->>'reason' is distinct from 'idempotency_conflict' then
    raise exception 'Expected changed journal retry to conflict, got %',v_result;
  end if;

  v_result:=public.main_workspace_post_journal_entry(v_workspace,v_journal_id);
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected balanced journal to post, got %',v_result;
  end if;
  v_result:=public.main_workspace_trial_balance(v_workspace,current_date);
  if coalesce((v_result->>'balanced')::boolean,false) is not true then
    raise exception 'Expected posted trial balance to balance, got %',v_result;
  end if;
  v_report:=public.main_workspace_general_ledger(v_workspace,'1000',v_prior_start,v_prior_end);
  if coalesce((v_report->>'ok')::boolean,false) is not true
    or jsonb_array_length(v_report->'entries')<>2 then
    raise exception 'Expected two posted general-ledger entries in the completed period, got %',v_report;
  end if;
  v_report:=public.main_workspace_financial_statements(v_workspace,v_prior_start,v_prior_end);
  if coalesce((v_report->>'ok')::boolean,false) is not true
    or coalesce((v_report->'balance_sheet'->>'balanced')::boolean,false) is not true then
    raise exception 'Expected balanced financial statements for the completed period, got %',v_report;
  end if;

  -- Create a draft before manually seeding a closed period so the line trigger
  -- can be tested independently of the journal-header insert trigger.
  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,status,idempotency_key,created_by)
  values(v_workspace,'REG-CLOSED-DRAFT',v_test_start+5,'Regression closed-period draft','INR','draft',gen_random_uuid(),v_user)
  returning id into v_draft;
  -- Seed a draft line before closing the period so UPDATE/DELETE guards are
  -- exercised against a pre-existing row, not an empty result set.
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
  values(v_workspace,v_draft,v_cash,10,0);
  insert into public.workspace_accounting_periods(
    workspace_id,period_start,period_end,status,posted_entry_count,debit_total,credit_total,closed_by,closed_at
  ) values(v_workspace,v_test_start,v_test_end,'closed',0,0,0,v_user,now());

  v_blocked:=false;
  begin
    insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,status,idempotency_key,created_by)
    values(v_workspace,'REG-CLOSED-HEADER',v_test_start+7,'Must be blocked','INR','draft',gen_random_uuid(),v_user);
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Closed period accepted a new journal header'; end if;

  v_blocked:=false;
  begin
    insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
    values(v_workspace,v_draft,v_cash,10,0);
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Closed period accepted a new line on an existing draft'; end if;

  -- Existing draft journal headers and lines remain protected even if the
  -- journal was created before the period was closed.
  v_blocked:=false;
  begin
    update public.journal_entry_lines set memo='closed-period mutation'
    where workspace_id=v_workspace and entry_id=v_draft;
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Closed period allowed updating an existing draft journal line'; end if;

  v_blocked:=false;
  begin
    delete from public.journal_entry_lines
    where workspace_id=v_workspace and entry_id=v_draft;
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Closed period allowed deleting an existing draft journal line'; end if;

  v_blocked:=false;
  begin
    delete from public.journal_entries where workspace_id=v_workspace and id=v_draft;
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Closed period allowed deleting an existing draft journal header'; end if;

  v_blocked:=false;
  begin
    insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
    values(v_workspace,v_balanced,v_cash,1,0);
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Posted journal accepted an appended line'; end if;

  v_blocked:=false;
  begin
    update public.journal_entry_lines set memo='posted mutation'
    where workspace_id=v_workspace and entry_id=v_balanced;
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Posted journal lines were mutable'; end if;

  v_blocked:=false;
  begin
    delete from public.journal_entry_lines
    where workspace_id=v_workspace and entry_id=v_balanced;
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Posted journal lines could be deleted'; end if;

  v_blocked:=false;
  begin
    update public.journal_entries set description='Mutated posted journal' where id=v_balanced;
  exception when sqlstate '55000' then v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Posted journal header was mutable'; end if;
end;
$$;

select 'PASS accounting period close, per-journal balancing, current-month guard, closed-period header/line guards and posted-journal immutability';

rollback;
