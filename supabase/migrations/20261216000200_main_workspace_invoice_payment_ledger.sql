-- Main Workspace payment ledger for issued invoices.
-- Payments are recorded against the canonical public.invoices row; legacy global.* ledgers remain separate.
begin;

alter table public.invoices
  add column if not exists amount_paid_minor bigint not null default 0;

-- Payment balances and issued invoice status are server-owned. Only the service-role
-- payment/issuance functions may change them; draft and local-only records remain unaffected.
create or replace function public.guard_main_workspace_invoice_payment_fields()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $function$
begin
  if old.is_draft is distinct from true
    and coalesce(auth.role(), '') <> 'service_role'
    and (
      new.amount_paid_minor is distinct from old.amount_paid_minor
      or new.status is distinct from old.status
    ) then
    raise exception using errcode='42501', message='INVOICE_PAYMENT_FIELDS_SERVER_ONLY';
  end if;
  return new;
end;
$function$;

drop trigger if exists main_workspace_invoice_payment_fields_guard on public.invoices;
create trigger main_workspace_invoice_payment_fields_guard
before update on public.invoices
for each row execute function public.guard_main_workspace_invoice_payment_fields();


do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.invoices'::regclass
      and conname='invoices_amount_paid_minor_nonnegative'
  ) then
    alter table public.invoices
      add constraint invoices_amount_paid_minor_nonnegative
      check (amount_paid_minor >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.invoices'::regclass
      and conname='invoices_amount_paid_minor_within_total'
  ) then
    alter table public.invoices
      add constraint invoices_amount_paid_minor_within_total
      check (amount_paid_minor <= greatest(round(coalesce(total,0) * 100)::bigint,0));
  end if;
end
$constraints$;

create table if not exists public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  payment_date date not null,
  method text not null check (length(method) between 1 and 80),
  reference text,
  notes text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  constraint invoice_payments_reference_length check (reference is null or length(reference) <= 160),
  constraint invoice_payments_notes_length check (notes is null or length(notes) <= 1000)
);

create unique index if not exists invoice_payments_workspace_idempotency_uq
  on public.invoice_payments(workspace_id,idempotency_key);

create index if not exists invoice_payments_workspace_invoice_date_idx
  on public.invoice_payments(workspace_id,invoice_id,payment_date desc,created_at desc);

alter table public.invoice_payments enable row level security;

drop policy if exists invoice_payments_read on public.invoice_payments;
create policy invoice_payments_read
  on public.invoice_payments
  for select to authenticated
  using (public.has_ws_role(
    workspace_id,
    array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]
  ));

revoke all on public.invoice_payments from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.invoice_payments from authenticated;
grant select on public.invoice_payments to authenticated;
grant all on public.invoice_payments to service_role;

create or replace function public.main_workspace_record_invoice_payment(
  p_user_id uuid,
  p_workspace_id text,
  p_invoice_id uuid,
  p_amount_minor bigint,
  p_currency_code text,
  p_payment_date date,
  p_method text,
  p_reference text,
  p_notes text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_role text;
  v_invoice public.invoices%rowtype;
  v_existing public.invoice_payments%rowtype;
  v_payment public.invoice_payments%rowtype;
  v_currency text;
  v_method text;
  v_reference text;
  v_notes text;
  v_total_minor bigint;
  v_remaining_minor bigint;
  v_new_paid_minor bigint;
begin
  v_method := nullif(btrim(coalesce(p_method,'')),'');
  v_reference := nullif(btrim(coalesce(p_reference,'')),'');
  v_notes := nullif(btrim(coalesce(p_notes,'')),'');

  if p_user_id is null or nullif(btrim(coalesce(p_workspace_id,'')),'') is null
    or p_invoice_id is null or p_idempotency_key is null
    or p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 9000000000000000
    or p_currency_code is null or upper(p_currency_code) !~ '^[A-Z]{3}$'
    or p_payment_date is null or v_method is null
    or length(v_method) > 80 or coalesce(length(v_reference),0) > 160
    or coalesce(length(v_notes),0) > 1000 then
    return jsonb_build_object('ok',false,'reason','invalid_payment');
  end if;

  select p.role::text into v_role
  from public.profiles p
  where p.id=p_user_id
    and p.workspace_id=p_workspace_id
  limit 1;

  if v_role is null then
    return jsonb_build_object('ok',false,'reason','access_denied');
  end if;
  if v_role not in ('admin','manager') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id || ':invoice-payment:' || p_idempotency_key::text,0));

  select * into v_existing
  from public.invoice_payments
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key
  for update;

  if found then
    if v_existing.invoice_id <> p_invoice_id
      or v_existing.amount_minor <> p_amount_minor
      or v_existing.currency_code <> upper(p_currency_code)
      or v_existing.payment_date <> p_payment_date
      or v_existing.method <> v_method
      or coalesce(v_existing.reference,'') <> coalesce(v_reference,'')
      or coalesce(v_existing.notes,'') <> coalesce(v_notes,'') then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;

    select * into v_invoice
    from public.invoices
    where id=v_existing.invoice_id and workspace_id=p_workspace_id;

    return jsonb_build_object(
      'ok',true,'duplicate',true,
      'payment',to_jsonb(v_existing),
      'invoice',jsonb_build_object(
        'id',v_invoice.id,'number',v_invoice.number,'status',v_invoice.status,
        'currency',v_invoice.currency,'total',v_invoice.total,
        'amount_paid_minor',v_invoice.amount_paid_minor,
        'invoice_snapshot',v_invoice.invoice_snapshot
      )
    );
  end if;

  select * into v_invoice
  from public.invoices
  where id=p_invoice_id and workspace_id=p_workspace_id
  for update;

  if v_invoice.id is null then
    return jsonb_build_object('ok',false,'reason','invoice_not_found');
  end if;
  if v_invoice.is_draft is distinct from false
    or v_invoice.status <> 'Pending' then
    return jsonb_build_object('ok',false,'reason','invoice_not_payable');
  end if;

  v_currency := upper(coalesce(v_invoice.currency,''));
  if upper(p_currency_code) <> v_currency then
    return jsonb_build_object('ok',false,'reason','invalid_currency');
  end if;
  if p_payment_date < v_invoice.issue_date or p_payment_date > current_date + 1 then
    return jsonb_build_object('ok',false,'reason','invalid_payment_date');
  end if;

  v_total_minor := round(coalesce(v_invoice.total,0) * 100)::bigint;
  if v_total_minor <= 0 or v_invoice.amount_paid_minor < 0
    or v_invoice.amount_paid_minor > v_total_minor then
    return jsonb_build_object('ok',false,'reason','invalid_invoice_amount');
  end if;

  v_remaining_minor := v_total_minor - v_invoice.amount_paid_minor;
  if p_amount_minor > v_remaining_minor then
    return jsonb_build_object('ok',false,'reason','overpayment','remaining_minor',v_remaining_minor);
  end if;

  v_new_paid_minor := v_invoice.amount_paid_minor + p_amount_minor;

  insert into public.invoice_payments(
    workspace_id,invoice_id,amount_minor,currency_code,payment_date,
    method,reference,notes,recorded_by,idempotency_key
  ) values (
    p_workspace_id,p_invoice_id,p_amount_minor,v_currency,p_payment_date,
    v_method,v_reference,v_notes,p_user_id,p_idempotency_key
  ) returning * into v_payment;

  update public.invoices
  set amount_paid_minor=v_new_paid_minor,
      status=case when v_new_paid_minor=v_total_minor then 'Paid' else 'Pending' end
  where id=p_invoice_id and workspace_id=p_workspace_id
  returning * into v_invoice;

  return jsonb_build_object(
    'ok',true,'duplicate',false,
    'payment',to_jsonb(v_payment),
    'invoice',jsonb_build_object(
      'id',v_invoice.id,'number',v_invoice.number,'status',v_invoice.status,
      'currency',v_invoice.currency,'total',v_invoice.total,
      'amount_paid_minor',v_invoice.amount_paid_minor,
      'invoice_snapshot',v_invoice.invoice_snapshot
    )
  );
end;
$function$;

revoke all on function public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid) to service_role;

commit;
