\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration test for Main Workspace recurring schedules.
begin;

set session_replication_role = replica;
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
values ('55555555-5555-4555-8555-555555555555','recurring-regression@example.test','{}'::jsonb,'{}'::jsonb)
on conflict(id) do nothing;
set session_replication_role = origin;

select set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
select set_config('request.jwt.claim.role','service_role',true);

insert into public.profiles(id,email,full_name,role,workspace_id)
values ('55555555-5555-4555-8555-555555555555','recurring-regression@example.test','Recurring Regression','admin','workspace-recurring-regression')
on conflict(id) do update set role='admin',workspace_id='workspace-recurring-regression';

select set_config('request.jwt.claim.role','authenticated',true);

insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
values ('workspace-recurring-regression','IN','en-IN','INR','55555555-5555-4555-8555-555555555555')
on conflict(workspace_id) do nothing;

do $chart_seed$
begin
 if not exists(select 1 from public.accounting_accounts where workspace_id='workspace-recurring-regression' and code='1100' and account_type='asset' and is_active)
   or not exists(select 1 from public.accounting_accounts where workspace_id='workspace-recurring-regression' and code='4000' and account_type='revenue' and is_active)
   or not exists(select 1 from public.accounting_accounts where workspace_id='workspace-recurring-regression' and code='2100' and account_type='liability' and is_active) then
  raise exception 'Main Workspace provisioning did not seed the required invoice chart accounts';
 end if;
end;
$chart_seed$;

select set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
select set_config('request.jwt.claim.role','authenticated',true);

insert into public.invoices(
 id,workspace_id,created_by,number,client_name,issue_date,due_date,currency,status,is_draft,
 subtotal,tax_value,cgst,sgst,igst,total,invoice_snapshot
) values (
 '55555555-5555-4555-8555-000000000001','workspace-recurring-regression',
 '55555555-5555-4555-8555-555555555555','REG-REC-001','Recurring Customer',
 current_date-10,current_date+20,'INR','Pending',false,100,18,9,9,0,118,
 '{"workspaceCountryCode":"IN","globalTax":{"countryCode":"IN"}}'::jsonb
);

insert into public.invoice_items(invoice_id,description,quantity,rate,gst_rate,hsn_sac_code,unit_code)
values ('55555555-5555-4555-8555-000000000001','Regression service',2,50,18,'9983','OTH');

-- Issuing an invoice must create a balanced posted journal. Its lines are
-- inserted while draft, then the journal is atomically transitioned to posted.
do $invoice_journal$
declare
 v_entry public.journal_entries%rowtype;
 v_lines integer;
 v_debits numeric;
 v_credits numeric;
begin
 select * into v_entry from public.journal_entries
 where workspace_id='workspace-recurring-regression'
   and source_type='invoice_issued'
   and source_id='55555555-5555-4555-8555-000000000001';
 if not found or v_entry.status<>'posted' then
  raise exception 'Issued invoice did not produce a posted journal entry';
 end if;
 if v_entry.entry_number<>'AUTO-INV-55555555555545558555000000000001' then
  raise exception 'Invoice journal number did not retain the full invoice UUID: %',v_entry.entry_number;
 end if;
 select count(*),coalesce(sum(debit),0),coalesce(sum(credit),0)
 into v_lines,v_debits,v_credits
 from public.journal_entry_lines
 where workspace_id=v_entry.workspace_id and entry_id=v_entry.id;
 if v_lines<2 or v_debits<>v_credits or v_debits<>118 then
  raise exception 'Invoice journal is not balanced: lines %, debit %, credit %',v_lines,v_debits,v_credits;
 end if;
 begin
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit,memo)
  select v_entry.workspace_id,v_entry.id,id,0,0,'forbidden post-issue append'
  from public.accounting_accounts
  where workspace_id=v_entry.workspace_id and code='4000' limit 1;
  raise exception 'Posted journal line append unexpectedly succeeded';
 exception when sqlstate '55000' then
  null;
 end;
end;
$invoice_journal$;

insert into public.invoices(
 id,workspace_id,created_by,number,client_name,issue_date,currency,status,is_draft,
 subtotal,tax_value,total,invoice_snapshot
) values (
 '55555555-5555-4555-8555-000000000002','workspace-recurring-regression',
 '55555555-5555-4555-8555-555555555555','REG-REC-US','Country Mismatch',
 current_date-5,'INR','Pending',false,100,0,100,
 '{"workspaceCountryCode":"US","globalTax":{"countryCode":"US"}}'::jsonb
);

-- Simulate a legacy/malformed row that predates the workspace currency guard.
set session_replication_role = replica;
insert into public.invoices(
 id,workspace_id,created_by,number,client_name,issue_date,currency,status,is_draft,
 subtotal,tax_value,total,invoice_snapshot
) values (
 '55555555-5555-4555-8555-000000000003','workspace-recurring-regression',
 '55555555-5555-4555-8555-555555555555','REG-REC-USD','Currency Mismatch',
 current_date-5,'USD','Pending',false,100,0,100,
 '{"workspaceCountryCode":"IN","globalTax":{"countryCode":"IN"}}'::jsonb
);
set session_replication_role = origin;

do $$
declare
 v_workspace text := 'workspace-recurring-regression';
 v_user uuid := '55555555-5555-4555-8555-555555555555';
 v_source uuid := '55555555-5555-4555-8555-000000000001';
 v_country_mismatch uuid := '55555555-5555-4555-8555-000000000002';
 v_currency_mismatch uuid := '55555555-5555-4555-8555-000000000003';
 v_key uuid := '55555555-5555-4555-8555-111111111111';
 v_generation_key uuid := '55555555-5555-4555-8555-222222222222';
 v_source_pause_key uuid := '55555555-5555-4555-8555-333333333333';
 v_country_pause_key uuid := '55555555-5555-4555-8555-444444444444';
 v_schedule uuid;
 v_generation_schedule uuid;
 v_source_pause_schedule uuid;
 v_country_pause_schedule uuid;
 v_generated_invoice uuid;
 v_result jsonb;
 v_count integer;
 v_status text;
 v_next date;
begin
 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_source,'monthly',1,current_date,null,v_key
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then
  raise exception 'Expected recurring schedule creation, got %',v_result;
 end if;
 v_schedule:=(v_result->>'schedule_id')::uuid;

 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_source,'monthly',1,current_date,null,v_key
 );
 if coalesce((v_result->>'duplicate')::boolean,false) is not true then
  raise exception 'Expected recurring schedule retry to be idempotent, got %',v_result;
 end if;

 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_source,'weekly',1,current_date,null,v_key
 );
 if v_result->>'reason' is distinct from 'idempotency_conflict' then
  raise exception 'Expected changed schedule request to conflict, got %',v_result;
 end if;

 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_country_mismatch,'monthly',1,current_date,null,
  '55555555-5555-4555-8555-555555555551'
 );
 if v_result->>'reason' is distinct from 'source_invoice_country_mismatch' then
  raise exception 'Expected source invoice country mismatch to be rejected, got %',v_result;
 end if;

 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_currency_mismatch,'monthly',1,current_date,null,
  '55555555-5555-4555-8555-555555555552'
 );
 if v_result->>'reason' is distinct from 'source_invoice_currency_mismatch' then
  raise exception 'Expected source invoice currency mismatch to be rejected, got %',v_result;
 end if;

 v_result:=public.main_workspace_recurring_schedule_set_status(v_workspace,v_schedule,'paused');
 if coalesce((v_result->>'ok')::boolean,false) is not true then
  raise exception 'Expected schedule pause, got %',v_result;
 end if;
 v_result:=public.main_workspace_recurring_schedule_set_status(v_workspace,v_schedule,'paused');
 if coalesce((v_result->>'duplicate')::boolean,false) is not true then
  raise exception 'Expected idempotent pause retry, got %',v_result;
 end if;
 v_result:=public.main_workspace_recurring_schedule_set_status(v_workspace,v_schedule,'cancelled');
 if coalesce((v_result->>'ok')::boolean,false) is not true then
  raise exception 'Expected schedule cancellation, got %',v_result;
 end if;
 v_result:=public.main_workspace_recurring_schedule_set_status(v_workspace,v_schedule,'active');
 if v_result->>'reason' is distinct from 'schedule_terminal' then
  raise exception 'Cancelled schedule was reactivated, got %',v_result;
 end if;

 -- Generate one draft from the valid issued source and preserve HSN/UQC and
 -- the source country snapshot. The generated invoice must remain a draft.
 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_source,'monthly',1,current_date,null,v_generation_key
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then
  raise exception 'Expected draft-generation schedule, got %',v_result;
 end if;
 v_generation_schedule:=(v_result->>'schedule_id')::uuid;
 v_count:=public.main_workspace_generate_recurring_invoice_drafts();
 if v_count<>1 then raise exception 'Expected exactly one recurring draft, got %',v_count; end if;
 select generated_invoice_id into v_generated_invoice
  from public.recurring_invoice_generations
  where schedule_id=v_generation_schedule and occurrence_date=current_date;
 if v_generated_invoice is null then raise exception 'Recurring generation ledger row missing'; end if;
 if not exists(select 1 from public.invoices where id=v_generated_invoice and is_draft=true and status='Draft'
   and invoice_snapshot->>'workspaceCountryCode'='IN') then
  raise exception 'Recurring output was not a country-bound draft invoice';
 end if;
 if exists(select 1 from public.journal_entries
   where workspace_id=v_workspace and source_type='invoice_issued'
    and source_id=v_generated_invoice::text) then
  raise exception 'Recurring draft was prematurely posted to the accounting ledger';
 end if;
 if not exists(select 1 from public.invoice_items where invoice_id=v_generated_invoice
   and hsn_sac_code='9983' and unit_code='OTH') then
  raise exception 'Recurring draft lost source HSN/SAC or unit metadata';
 end if;
 select next_run_on into v_next from public.recurring_invoice_schedules where id=v_generation_schedule;
 if v_next is distinct from public.main_workspace_next_recurring_date(
   current_date,'monthly',1,extract(day from current_date)::integer,extract(month from current_date)::integer
 ) then
  raise exception 'Recurring schedule did not advance using its original day anchor';
 end if;

 -- A source invoice cancelled after schedule creation must pause future drafts.
 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_source,'weekly',1,current_date,null,v_source_pause_key
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then
  raise exception 'Expected source-status pause schedule, got %',v_result;
 end if;
 v_source_pause_schedule:=(v_result->>'schedule_id')::uuid;
 update public.invoices set status='Cancelled' where id=v_source;
 v_count:=public.main_workspace_generate_recurring_invoice_drafts();
 select status into v_status from public.recurring_invoice_schedules where id=v_source_pause_schedule;
 if v_status is distinct from 'paused' then
  raise exception 'Schedule did not pause after source invoice cancellation: %',v_status;
 end if;

 -- A workspace country/currency change must pause any still-active schedule.
 update public.invoices set status='Pending' where id=v_source;
 v_result:=public.main_workspace_create_recurring_invoice_schedule(
  v_workspace,v_source,'weekly',1,current_date,null,v_country_pause_key
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then
  raise exception 'Expected country-change pause schedule, got %',v_result;
 end if;
 v_country_pause_schedule:=(v_result->>'schedule_id')::uuid;
 update public.workspace_settings set country_code='US',locale_code='en-US',currency_code='USD'
  where workspace_id=v_workspace;
 v_count:=public.main_workspace_generate_recurring_invoice_drafts();
 select status into v_status from public.recurring_invoice_schedules where id=v_country_pause_schedule;
 if v_status is distinct from 'paused' then
  raise exception 'Schedule did not pause after workspace country/currency change: %',v_status;
 end if;
end;
$$;

select 'PASS recurring schedule idempotency, country/currency guards, terminal states, anchored dates, draft-only generation and HSN/UQC preservation';

rollback;
