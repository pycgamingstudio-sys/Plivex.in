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

\i supabase/migrations/20261217220000_main_workspace_invoice_payment_ledger.sql

set request.jwt.claim.sub='00000000-0000-4000-8000-000000000011';
do $invoice_payment_ledger$
declare v_result jsonb; v_duplicate jsonb; v_overpay jsonb; v_invalid jsonb;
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
 begin
  update public.invoices set status='Pending' where id='20000000-0000-4000-8000-000000000011';
  raise exception 'paid invoice was unexpectedly reopened';
 exception when SQLSTATE '55000' then null;
 end;
end;
$invoice_payment_ledger$;
select 'Main Workspace invoice payment ledger integration tests passed' as result;
