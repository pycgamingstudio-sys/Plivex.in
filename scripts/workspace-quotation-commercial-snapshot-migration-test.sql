-- Disposable PostgreSQL integration test for complete workspace quotation persistence.
-- This runs only in the CI PostgreSQL service.
create table if not exists public.quotations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  number text not null,
  client_name text not null,
  date date not null,
  total numeric(18,2) not null default 0,
  status text not null default 'draft',
  tax_rate numeric(7,4) not null default 0,
  items jsonb not null default '[]'::jsonb,
  tax_estimate jsonb,
  currency_code text not null default 'INR',
  created_at timestamptz not null default now()
);
alter table public.quotations
  add column if not exists workspace_id text,
  add column if not exists number text not null default '',
  add column if not exists client_name text not null default '',
  add column if not exists date date not null default current_date,
  add column if not exists total numeric(18,2) not null default 0,
  add column if not exists status text not null default 'draft',
  add column if not exists tax_rate numeric(7,4) not null default 0,
  add column if not exists items jsonb not null default '[]'::jsonb,
  add column if not exists notes text,
  add column if not exists tax_estimate jsonb,
  add column if not exists currency_code text not null default 'INR',
  add column if not exists created_at timestamptz not null default now();

insert into public.quotations(id,workspace_id,number,client_name,date,total,items)
values ('20000000-0000-4000-8000-000000000001','sell-quote-test','QTN-BEFORE-MIGRATION','Existing customer',current_date,100,'[]'::jsonb)
on conflict (id) do nothing;

\i supabase/migrations/20261217210000_workspace_quotation_commercial_snapshot.sql

do $quotation_snapshot$
declare
  v_row public.quotations%rowtype;
begin
  select * into v_row from public.quotations where number='QTN-BEFORE-MIGRATION';
  if not found or v_row.client_email is null or v_row.shipping <> 0 or v_row.design <> 'classic' then
    raise exception 'existing quotation defaults were not preserved by the migration';
  end if;
  insert into public.quotations(
    id,workspace_id,number,client_name,date,total,items,client_email,business_name,
    shipping,flat_discount,pct_discount,payment_instructions,terms,notes,
    attachment_name,signature,design,tax_context
  ) values (
    '20000000-0000-4000-8000-000000000002','sell-quote-test','QTN-COMPLETE','Customer',current_date,90,'[]'::jsonb,
    'buyer@example.com','Plivex Demo',5,10,5,'Verified payment instructions',
    'Net 15','Thank you','scope.pdf','Approved by owner','executive',
    '{"countryCode":"IN","mode":"estimate"}'::jsonb
  );
  select * into v_row from public.quotations where number='QTN-COMPLETE';
  if v_row.client_email <> 'buyer@example.com' or v_row.payment_instructions <> 'Verified payment instructions'
    or v_row.terms <> 'Net 15' or v_row.design <> 'executive' or v_row.tax_context->>'countryCode' <> 'IN' then
    raise exception 'quotation commercial snapshot did not round-trip';
  end if;
  begin
    update public.quotations set pct_discount=101 where number='QTN-COMPLETE';
    raise exception 'percentage discount above 100 unexpectedly succeeded';
  exception when check_violation then null;
  end;
  begin
    update public.quotations set design='untrusted-design' where number='QTN-COMPLETE';
    raise exception 'unsupported quotation design unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$quotation_snapshot$;

select 'workspace quotation commercial snapshot migration tests passed' as result;
