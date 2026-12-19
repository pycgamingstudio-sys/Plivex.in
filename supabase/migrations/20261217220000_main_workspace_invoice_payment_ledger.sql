-- Main Workspace invoice receipts: immutable, idempotent payment records with partial-payment support.
begin;

create table if not exists public.main_workspace_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  amount numeric(18,4) not null check (amount > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  payment_date date not null,
  method text not null check (method in ('bank_transfer','cash','card','upi','cheque','other')),
  reference text not null default '' check (length(reference) <= 120),
  notes text not null default '' check (length(notes) <= 1000),
  idempotency_key uuid not null,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key)
);

create index if not exists main_workspace_invoice_payments_invoice_idx
  on public.main_workspace_invoice_payments(workspace_id, invoice_id, payment_date desc, created_at desc);

alter table public.main_workspace_invoice_payments enable row level security;
drop policy if exists main_workspace_invoice_payments_read on public.main_workspace_invoice_payments;
create policy main_workspace_invoice_payments_read
  on public.main_workspace_invoice_payments for select to authenticated
  using (public.has_ws_role(workspace_id, array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]));

revoke all on public.main_workspace_invoice_payments from public, anon, authenticated;
grant select on public.main_workspace_invoice_payments to authenticated;
grant all on public.main_workspace_invoice_payments to service_role;

create or replace function public.guard_main_workspace_invoice_payment_integrity()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_paid numeric(18,4) := 0;
begin
  if tg_op='UPDATE' then
    select coalesce(sum(amount),0) into v_paid
    from public.main_workspace_invoice_payments
    where workspace_id=old.workspace_id and invoice_id=old.id;

    if v_paid > 0 and (
      new.total is distinct from old.total
      or upper(new.currency) is distinct from upper(old.currency)
      or new.workspace_id is distinct from old.workspace_id
      or new.is_draft is distinct from old.is_draft
    ) then
      raise exception using errcode='55000',message='invoice_with_recorded_payments_is_immutable';
    end if;
    if v_paid > 0 and old.status='Paid' and new.status is distinct from 'Paid' then
      raise exception using errcode='55000',message='paid_invoice_cannot_be_reopened_without_a_reversal';
    end if;
  end if;

  if new.status='Paid' then
    select coalesce(sum(amount),0) into v_paid
    from public.main_workspace_invoice_payments
    where workspace_id=new.workspace_id and invoice_id=new.id;
    if v_paid < new.total then
      raise exception using errcode='23514',message='invoice_paid_status_requires_full_payment_ledger';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists guard_main_workspace_invoice_payment_integrity on public.invoices;
create trigger guard_main_workspace_invoice_payment_integrity
before insert or update on public.invoices
for each row execute function public.guard_main_workspace_invoice_payment_integrity();

create or replace function public.guard_invoice_items_after_payment()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_invoice_id uuid := case when tg_op='DELETE' then old.invoice_id else new.invoice_id end;
begin
  if exists(select 1 from public.main_workspace_invoice_payments where invoice_id=v_invoice_id) then
    raise exception using errcode='55000',message='invoice_lines_cannot_change_after_payment_is_recorded';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$function$;

drop trigger if exists guard_invoice_items_after_payment on public.invoice_items;
create trigger guard_invoice_items_after_payment
before insert or update or delete on public.invoice_items
for each row execute function public.guard_invoice_items_after_payment();

create or replace function public.main_workspace_record_invoice_payment(
  p_workspace_id text,
  p_invoice_id uuid,
  p_amount numeric,
  p_currency_code text,
  p_payment_date date,
  p_method text,
  p_reference text,
  p_notes text,
  p_idempotency_key uuid
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid := auth.uid();
  v_invoice public.invoices%rowtype;
  v_existing public.main_workspace_invoice_payments%rowtype;
  v_paid numeric(18,4);
  v_outstanding numeric(18,4);
  v_next_paid numeric(18,4);
  v_status text;
  v_payment public.main_workspace_invoice_payments%rowtype;
begin
  if v_user is null or p_workspace_id is null
    or not public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_invoice_id is null or p_amount is null or p_amount <= 0 or p_amount > 99999999999999
    or p_amount <> round(p_amount,2)
    or upper(coalesce(p_currency_code,'')) !~ '^[A-Z]{3}$'
    or p_payment_date is null
    or coalesce(p_method,'') not in ('bank_transfer','cash','card','upi','cheque','other')
    or coalesce(length(p_reference),0) > 120
    or coalesce(length(p_notes),0) > 1000
    or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_payment');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.main_workspace_invoice_payments
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.invoice_id <> p_invoice_id or v_existing.amount <> p_amount
      or v_existing.currency_code <> upper(p_currency_code) or v_existing.method <> p_method
      or v_existing.payment_date <> p_payment_date or v_existing.reference <> btrim(coalesce(p_reference,''))
      or v_existing.notes <> btrim(coalesce(p_notes,'')) then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    select * into v_invoice from public.invoices
      where id=p_invoice_id and workspace_id=p_workspace_id;
    select coalesce(sum(amount),0) into v_paid from public.main_workspace_invoice_payments
      where workspace_id=p_workspace_id and invoice_id=p_invoice_id;
    return jsonb_build_object('ok',true,'duplicate',true,'payment',to_jsonb(v_existing),
      'amount_paid',v_paid,'outstanding_amount',greatest(0,v_invoice.total-v_paid),
      'invoice_status',v_invoice.status);
  end if;

  select * into v_invoice from public.invoices
    where id=p_invoice_id and workspace_id=p_workspace_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  if v_invoice.is_draft or lower(coalesce(v_invoice.status,'')) in ('draft','cancelled','canceled','void') then
    return jsonb_build_object('ok',false,'reason','invoice_not_payable');
  end if;
  if upper(v_invoice.currency) <> upper(p_currency_code) then
    return jsonb_build_object('ok',false,'reason','currency_mismatch');
  end if;

  select coalesce(sum(amount),0) into v_paid from public.main_workspace_invoice_payments
    where workspace_id=p_workspace_id and invoice_id=p_invoice_id;
  v_outstanding := greatest(0,round(v_invoice.total-v_paid,4));
  if v_outstanding <= 0 then return jsonb_build_object('ok',false,'reason','invoice_already_paid'); end if;
  if p_amount > v_outstanding then
    return jsonb_build_object('ok',false,'reason','payment_exceeds_outstanding','outstanding_amount',v_outstanding);
  end if;

  insert into public.main_workspace_invoice_payments(
    workspace_id,invoice_id,amount,currency_code,payment_date,method,reference,notes,idempotency_key,recorded_by
  ) values (
    p_workspace_id,p_invoice_id,p_amount,upper(p_currency_code),p_payment_date,p_method,
    btrim(coalesce(p_reference,'')),btrim(coalesce(p_notes,'')),p_idempotency_key,v_user
  ) returning * into v_payment;

  v_next_paid := round(v_paid+p_amount,4);
  v_outstanding := greatest(0,round(v_invoice.total-v_next_paid,4));
  v_status := case when v_outstanding = 0 then 'Paid' else 'Pending' end;
  update public.invoices set status=v_status,updated_at=now()
    where id=p_invoice_id and workspace_id=p_workspace_id;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales.invoice_payment_recorded','invoice',p_invoice_id::text,
    jsonb_build_object('payment_id',v_payment.id,'invoice_number',v_invoice.number,
      'amount',p_amount,'currency_code',upper(p_currency_code),'method',p_method,
      'amount_paid',v_next_paid,'outstanding_amount',v_outstanding));

  return jsonb_build_object('ok',true,'duplicate',false,'payment',to_jsonb(v_payment),
    'amount_paid',v_next_paid,'outstanding_amount',v_outstanding,'invoice_status',v_status);
end;
$function$;

revoke all on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,date,text,text,text,uuid) from public,anon;
grant execute on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,date,text,text,text,uuid) to authenticated;

commit;
