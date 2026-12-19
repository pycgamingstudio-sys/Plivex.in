-- Disposable PostgreSQL integration test for the Main Workspace invoice payment ledger.
create schema if not exists auth;
create table if not exists auth.users(id uuid primary key);
DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.app_role AS ENUM ('admin','manager','employee','accountant'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
create table if not exists public.workspace_settings(id uuid primary key default gen_random_uuid(),workspace_id text unique not null);
create table if not exists public.profiles(id uuid primary key,workspace_id text,role public.app_role);
alter table public.profiles add column if not exists role public.app_role;
create table if not exists public.invoices(id uuid primary key);
alter table public.invoices
 add column if not exists workspace_id text,
 add column if not exists number text not null default '',
 add column if not exists status text not null default 'Pending',
 add column if not exists is_draft boolean not null default false,
 add column if not exists total numeric(18,4) not null default 0,
 add column if not exists currency text not null default 'INR',
 add column if not exists updated_at timestamptz not null default now();
create table if not exists public.invoice_items(id uuid primary key default gen_random_uuid());
alter table public.invoice_items
 add column if not exists invoice_id uuid,
 add column if not exists description text,
 add column if not exists quantity numeric,
 add column if not exists rate numeric,
 add column if not exists gst_rate numeric;
create table if not exists public.bank_statement_transactions(
 id uuid primary key,workspace_id text not null,import_id uuid,direction text not null,amount numeric(18,4) not null,
 currency_code text not null,transaction_date date not null,reference text not null default '',description text not null default '',
 status text not null default 'unmatched',matched_invoice_id uuid,unique(workspace_id,id)
);
create table if not exists public.workspace_audit_events(
 id uuid primary key default gen_random_uuid(),workspace_id text not null,actor_id uuid,action text,entity_type text,entity_id text,metadata jsonb
);
create or replace function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create or replace function public.has_ws_role(p_workspace_id text,p_roles public.app_role[])
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from public.profiles where id=auth.uid() and workspace_id=p_workspace_id and role=any(p_roles))
$$;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000011') on conflict do nothing;
insert into public.workspace_settings(id,workspace_id) values ('10000000-0000-4000-8000-000000000013','payment-test-workspace') on conflict (id) do update set workspace_id=excluded.workspace_id;
insert into public.profiles(id,workspace_id,role) values ('00000000-0000-4000-8000-000000000011','payment-test-workspace','accountant') on conflict (id) do update set workspace_id=excluded.workspace_id,role=excluded.role;
insert into public.invoices(id,workspace_id,number,status,is_draft,total,currency)
values ('20000000-0000-4000-8000-000000000011','payment-test-workspace','INV-PAY-001','Pending',false,100,'INR')
on conflict (id) do update set total=excluded.total,status='Pending',is_draft=false,currency='INR';

insert into public.invoices(id,workspace_id,number,status,is_draft,total,currency)
values ('20000000-0000-4000-8000-000000000099','payment-test-workspace','INV-OLD-099','Paid',false,80,'INR');
\i supabase/migrations/20261217220000_main_workspace_invoice_payment_ledger.sql
\i supabase/migrations/20261217230000_main_workspace_bank_invoice_payment_bridge.sql
\i supabase/migrations/20261217240000_main_workspace_invoice_payment_reversals.sql
alter table public.workspace_settings add column if not exists country_code text;
\i supabase/migrations/20261218230000_main_workspace_invoice_payment_country_context.sql

insert into public.invoices(id,workspace_id,number,status,is_draft,total,currency)
values ('20000000-0000-4000-8000-000000000012','payment-test-workspace','INV-BANK-001','Pending',false,80,'INR')
on conflict (id) do update set total=80,status='Pending',is_draft=false,currency='INR';
insert into public.bank_statement_transactions(id,workspace_id,import_id,direction,amount,currency_code,transaction_date,reference,description,status)
values ('40000000-0000-4000-8000-000000000011','payment-test-workspace','50000000-0000-4000-8000-000000000011','credit',80,'INR',current_date,'UTR-BANK-001','Customer receipt','unmatched')
on conflict (id) do update set amount=80,status='unmatched',direction='credit',currency_code='INR';

set request.jwt.claim.sub='00000000-0000-4000-8000-000000000011';
do $invoice_payment_ledger$
declare v_result jsonb; v_duplicate jsonb; v_overpay jsonb; v_invalid jsonb; v_bank jsonb; v_bank_duplicate jsonb; v_bank_over jsonb; v_reversal jsonb; v_reversal_duplicate jsonb; v_reversal_over jsonb;
begin
 v_invalid:=public.main_workspace_record_invoice_payment(
  'payment-test-workspace','20000000-0000-4000-8000-000000000011',1.001,'INR',current_date,'cash','','',
  '30000000-0000-4000-8000-000000000010');
 if v_invalid->>'reason'<>'invalid_payment' then raise exception 'fractional minor-unit payment was accepted: %',v_invalid; end if;
 update public.profiles set role='employee' where id='00000000-0000-4000-8000-000000000011';
 v_invalid:=public.main_workspace_record_invoice_payment(
  'payment-test-workspace','20000000-0000-4000-8000-000000000011',1,'INR',current_date,'cash','','',
  '30000000-0000-4000-8000-000000000014');
 if v_invalid->>'reason'<>'forbidden' then raise exception 'employee role unexpectedly recorded a payment: %',v_invalid; end if;
 update public.profiles set role='accountant' where id='00000000-0000-4000-8000-000000000011';
 v_result:=public.main_workspace_record_invoice_payment(
  'payment-test-workspace','20000000-0000-4000-8000-000000000011',40,'INR',current_date,'bank_transfer','UTR-001','First instalment',
  '30000000-0000-4000-8000-000000000011');
 if coalesce((v_result->>'ok')::boolean,false) is not true or (v_result->>'outstanding_amount')::numeric<>60 then
   raise exception 'partial payment failed: %',v_result;
 end if;
 update public.invoices set updated_at=now() where id='20000000-0000-4000-8000-000000000099';
 begin
  update public.invoices set status='Cancelled' where id='20000000-0000-4000-8000-000000000011';
  raise exception 'partially paid invoice was cancelled without reversing receipts';
 exception when SQLSTATE '55000' then null;
 end;
 if v_result->>'invoice_status'<>'Pending' then raise exception 'partial payment must keep invoice pending'; end if;
 begin
  update public.invoices set status='Paid' where id='20000000-0000-4000-8000-000000000011';
  raise exception 'direct Paid status change unexpectedly succeeded';
 exception when check_violation then null;
 end;
 begin
  update public.invoices set total=90 where id='20000000-0000-4000-8000-000000000011';
  raise exception 'invoice total edit after payment unexpectedly succeeded';
 exception when SQLSTATE '55000' then null;
 end;
 v_duplicate:=public.main_workspace_record_invoice_payment(
  'payment-test-workspace','20000000-0000-4000-8000-000000000011',40,'INR',current_date,'bank_transfer','UTR-001','First instalment',
  '30000000-0000-4000-8000-000000000011');
 if coalesce((v_duplicate->>'duplicate')::boolean,false) is not true then raise exception 'idempotent retry created a second payment'; end if;
 v_overpay:=public.main_workspace_record_invoice_payment(
  'payment-test-workspace','20000000-0000-4000-8000-000000000011',61,'INR',current_date,'cash','','',
  '30000000-0000-4000-8000-000000000012');
 if v_overpay->>'reason'<>'payment_exceeds_outstanding' then raise exception 'overpayment was not rejected: %',v_overpay; end if;
 v_bank:=public.main_workspace_allocate_bank_credit_to_main_invoice(
  'payment-test-workspace','40000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000012',5000,
  '30000000-0000-4000-8000-000000000015','First bank allocation');
 if coalesce((v_bank->>'ok')::boolean,false) is not true or (v_bank->>'remaining_bank_minor')::bigint<>3000 then
  raise exception 'bank partial allocation failed: %',v_bank;
 end if;
 v_bank_duplicate:=public.main_workspace_allocate_bank_credit_to_main_invoice(
  'payment-test-workspace','40000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000012',5000,
  '30000000-0000-4000-8000-000000000015','First bank allocation');
 if coalesce((v_bank_duplicate->>'duplicate')::boolean,false) is not true then
  raise exception 'bank allocation idempotent retry failed: %',v_bank_duplicate;
 end if;
 v_bank_over:=public.main_workspace_allocate_bank_credit_to_main_invoice(
  'payment-test-workspace','40000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000012',3100,
  '30000000-0000-4000-8000-000000000016','Over bank allocation');
 if v_bank_over->>'reason'<>'allocation_exceeds_unallocated_bank_amount' then
  raise exception 'bank over-allocation was not rejected: %',v_bank_over;
 end if;
 v_bank:=public.main_workspace_allocate_bank_credit_to_main_invoice(
  'payment-test-workspace','40000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000012',3000,
  '30000000-0000-4000-8000-000000000017','Final bank allocation');
 if coalesce((v_bank->>'ok')::boolean,false) is not true or v_bank->>'transaction_status'<>'matched' then
  raise exception 'bank final allocation failed: %',v_bank;
 end if;
 if (select status from public.invoices where id='20000000-0000-4000-8000-000000000012')<>'Paid' then
  raise exception 'bank allocations did not update canonical invoice payment status';
 end if;
 if (select count(*) from public.main_workspace_bank_invoice_allocations where transaction_id='40000000-0000-4000-8000-000000000011')<>2 then
  raise exception 'bank allocation ledger should contain exactly two successful allocations';
 end if;
 if (select status from public.bank_statement_transactions where id='40000000-0000-4000-8000-000000000011')<>'matched' then
  raise exception 'fully allocated bank transaction was not marked matched';
 end if;

 v_result:=public.main_workspace_record_invoice_payment(
  'payment-test-workspace','20000000-0000-4000-8000-000000000011',60,'INR',current_date,'upi','UPI-002','Final instalment',
  '30000000-0000-4000-8000-000000000013');
 if v_result->>'invoice_status'<>'Paid' or (v_result->>'outstanding_amount')::numeric<>0 then
   raise exception 'final payment did not close invoice: %',v_result;
 end if;
 if (select count(*) from public.main_workspace_invoice_payments where invoice_id='20000000-0000-4000-8000-000000000011')<>2 then
   raise exception 'payment ledger should contain exactly two successful entries';
 end if;
 if (select status from public.invoices where id='20000000-0000-4000-8000-000000000011')<>'Paid' then
   raise exception 'invoice status did not update after full payment';
 end if;
 update public.profiles set role='employee' where id='00000000-0000-4000-8000-000000000011';
 v_reversal:=public.main_workspace_reverse_invoice_payment(
  'payment-test-workspace',(v_result->'payment'->>'id')::uuid,10,current_date,'Customer overpayment correction','REFUND-001',
  '30000000-0000-4000-8000-000000000018');
 if v_reversal->>'reason'<>'forbidden' then raise exception 'employee role unexpectedly reversed a payment: %',v_reversal; end if;
 update public.profiles set role='accountant' where id='00000000-0000-4000-8000-000000000011';
 v_reversal:=public.main_workspace_reverse_invoice_payment(
  'payment-test-workspace',(v_result->'payment'->>'id')::uuid,20,current_date,'Customer overpayment correction','REFUND-001',
  '30000000-0000-4000-8000-000000000018');
 if coalesce((v_reversal->>'ok')::boolean,false) is not true or (v_reversal->>'outstanding_amount')::numeric<>20
   or v_reversal->>'invoice_status'<>'Pending' then
  raise exception 'partial payment reversal did not reopen the outstanding balance: %',v_reversal;
 end if;
 v_reversal_duplicate:=public.main_workspace_reverse_invoice_payment(
  'payment-test-workspace',(v_result->'payment'->>'id')::uuid,20,current_date,'Customer overpayment correction','REFUND-001',
  '30000000-0000-4000-8000-000000000018');
 if coalesce((v_reversal_duplicate->>'duplicate')::boolean,false) is not true then
  raise exception 'payment reversal idempotent retry failed: %',v_reversal_duplicate;
 end if;
 v_reversal_over:=public.main_workspace_reverse_invoice_payment(
  'payment-test-workspace',(v_result->'payment'->>'id')::uuid,41,current_date,'Excess reversal attempt','REFUND-002',
  '30000000-0000-4000-8000-000000000019');
 if v_reversal_over->>'reason'<>'reversal_exceeds_unreversed_payment' then
  raise exception 'reversal beyond original receipt was not rejected: %',v_reversal_over;
 end if;
 v_result:=public.main_workspace_record_invoice_payment(
  'payment-test-workspace','20000000-0000-4000-8000-000000000011',20,'INR',current_date,'cash','CASH-003','Replacement receipt',
  '30000000-0000-4000-8000-000000000020');
 if v_result->>'invoice_status'<>'Paid' or (v_result->>'outstanding_amount')::numeric<>0 then
  raise exception 'new receipt after reversal did not restore invoice balance: %',v_result;
 end if;
 begin
  update public.invoices set status='Pending' where id='20000000-0000-4000-8000-000000000011';
  raise exception 'paid invoice was unexpectedly reopened';
 exception when SQLSTATE '55000' then null;
 end;
end;
$invoice_payment_ledger$;
select 'Main Workspace invoice payment ledger integration tests passed' as result;
