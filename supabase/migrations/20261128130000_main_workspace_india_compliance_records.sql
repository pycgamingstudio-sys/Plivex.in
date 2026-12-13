-- Main Workspace India tax records: TDS and invoice HSN/SAC/unit metadata only.
-- E-invoice, e-way bill and provider-connection work remain deferred.
begin;

alter table public.invoice_items add column if not exists hsn_sac_code text;
alter table public.invoice_items add column if not exists unit_code text not null default 'OTH';
alter table public.invoice_items add constraint invoice_items_hsn_sac_code_format
  check (hsn_sac_code is null or hsn_sac_code ~ '^[0-9]{4,8}$');
alter table public.invoice_items add constraint invoice_items_unit_code_format
  check (unit_code ~ '^[A-Z0-9]{2,8}$');

create table if not exists public.workspace_tds_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  source_type text not null check (source_type in ('vendor_payment','professional_fee','rent','contractor','commission','other')),
  source_reference text,
  deductee_name text not null check (length(btrim(deductee_name)) between 1 and 200),
  deductee_pan text not null default '' check (deductee_pan = '' or deductee_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  section_code text not null check (section_code ~ '^19[0-9A-Z]{1,3}$'),
  deduction_date date not null,
  payment_date date,
  currency_code text not null default 'INR' check (currency_code = 'INR'),
  gross_amount_minor bigint not null check (gross_amount_minor > 0 and gross_amount_minor <= 9000000000000000),
  tds_rate_bps integer not null check (tds_rate_bps between 0 and 10000),
  tds_amount_minor bigint not null check (tds_amount_minor >= 0 and tds_amount_minor <= gross_amount_minor),
  net_amount_minor bigint generated always as (gross_amount_minor - tds_amount_minor) stored,
  financial_year text not null check (financial_year ~ '^20[0-9]{2}-[0-9]{2}$'),
  quarter text not null check (quarter in ('Q1','Q2','Q3','Q4')),
  status text not null default 'draft' check (status in ('draft','deducted','deposited','filed','reversed')),
  challan_number text,
  challan_date date,
  bsr_code text,
  deposit_reference text,
  notes text,
  idempotency_key uuid not null,
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id,idempotency_key),
  check (tds_amount_minor = round(gross_amount_minor::numeric * tds_rate_bps / 10000)::bigint),
  check ((status in ('deposited','filed') and challan_number is not null and challan_date is not null and bsr_code is not null) or status not in ('deposited','filed'))
);
create index if not exists workspace_tds_entries_period_idx
  on public.workspace_tds_entries(workspace_id,financial_year,quarter,deduction_date desc);
create index if not exists workspace_tds_entries_status_idx
  on public.workspace_tds_entries(workspace_id,status,deduction_date desc);

alter table public.workspace_tds_entries enable row level security;
revoke all on public.workspace_tds_entries from public,anon,authenticated;
grant all on public.workspace_tds_entries to service_role;

create or replace function public.audit_workspace_india_compliance_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row jsonb := to_jsonb(new);
  v_actor uuid;
  v_action text;
  v_metadata jsonb;
begin
  v_actor := coalesce(
    nullif(v_row->>'updated_by','')::uuid,
    nullif(v_row->>'created_by','')::uuid
  );
  if v_actor is null then
    raise exception using errcode='23502',message='Compliance audit actor is required';
  end if;
  v_action := 'compliance.tds.entry.'||lower(tg_op);
  v_metadata := jsonb_strip_nulls(jsonb_build_object(
    'status',v_row->>'status',
    'section_code',v_row->>'section_code'
  ));
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(v_row->>'workspace_id',v_actor,v_action,'tds_entry',v_row->>'id',v_metadata);
  return new;
end;
$function$;
revoke all on function public.audit_workspace_india_compliance_change() from public,anon,authenticated;

drop trigger if exists workspace_tds_entries_audit on public.workspace_tds_entries;
create trigger workspace_tds_entries_audit after insert or update on public.workspace_tds_entries
for each row execute function public.audit_workspace_india_compliance_change();

commit;
