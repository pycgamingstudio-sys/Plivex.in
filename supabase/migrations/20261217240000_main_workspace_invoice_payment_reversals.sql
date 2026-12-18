-- Append-only payment reversals for corrections/refunds recorded outside Plivex.
-- This records the financial reversal; it does not initiate a bank/card refund.
begin;

create table if not exists public.main_workspace_invoice_payment_reversals (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  payment_id uuid not null references public.main_workspace_invoice_payments(id) on delete restrict,
  amount numeric(18,4) not null check (amount > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  reversal_date date not null,
  reason text not null check (length(reason) between 5 and 1000),
  reference text not null default '' check (length(reference)<=120),
  idempotency_key uuid not null,
  reversed_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,idempotency_key)
);
create index if not exists main_workspace_invoice_payment_reversals_payment_idx
  on public.main_workspace_invoice_payment_reversals(workspace_id,payment_id,reversal_date desc);
create index if not exists main_workspace_invoice_payment_reversals_invoice_idx
  on public.main_workspace_invoice_payment_reversals(workspace_id,invoice_id,reversal_date desc);

alter table public.main_workspace_invoice_payment_reversals enable row level security;
drop policy if exists main_workspace_invoice_payment_reversals_read on public.main_workspace_invoice_payment_reversals;
create policy main_workspace_invoice_payment_reversals_read
  on public.main_workspace_invoice_payment_reversals for select to authenticated
  using (public.has_ws_role(workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]));
revoke all on public.main_workspace_invoice_payment_reversals from public,anon,authenticated;
grant select on public.main_workspace_invoice_payment_reversals to authenticated;
grant all on public.main_workspace_invoice_payment_reversals to service_role;

create or replace function public.guard_main_workspace_invoice_payment_integrity()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_receipts numeric(18,4):=0;
  v_reversed numeric(18,4):=0;
  v_net_paid numeric(18,4):=0;
begin
  select coalesce(sum(amount),0) into v_receipts
  from public.main_workspace_invoice_payments
  where workspace_id=new.workspace_id and invoice_id=new.id;
  select coalesce(sum(amount),0) into v_reversed
  from public.main_workspace_invoice_payment_reversals
  where workspace_id=new.workspace_id and invoice_id=new.id;
  v_net_paid:=greatest(0,v_receipts-v_reversed);

  -- Older invoices may already have been settled before the ledger was introduced.
  if tg_op='UPDATE' and (v_receipts>0 or old.status='Paid') and (
    new.total is distinct from old.total
    or upper(new.currency) is distinct from upper(old.currency)
    or new.workspace_id is distinct from old.workspace_id
    or new.is_draft is distinct from old.is_draft
  ) then
    raise exception using errcode='55000',message='invoice_with_recorded_payments_is_immutable';
  end if;
  if tg_op='UPDATE' and old.status='Paid' and new.status is distinct from 'Paid'
    and not (new.status='Pending' and v_net_paid<new.total and v_reversed>0) then
    raise exception using errcode='55000',message='paid_invoice_cannot_be_reopened_without_a_payment_reversal';
  end if;
  if tg_op='UPDATE' and old.status='Paid' and new.status='Paid' and v_receipts=0 then
    return new;
  end if;
  if v_net_paid>0 and lower(new.status) in ('cancelled','canceled','void') then
    raise exception using errcode='55000',message='reverse_receipts_before_cancelling_invoice';
  end if;
  if new.status='Paid' and v_net_paid<new.total then
    raise exception using errcode='23514',message='invoice_paid_status_requires_full_net_payment_ledger';
  end if;
  return new;
end;
$function$;

create or replace function public.main_workspace_record_invoice_payment(
  p_workspace_id text,p_invoice_id uuid,p_amount numeric,p_currency_code text,p_payment_date date,
  p_method text,p_reference text,p_notes text,p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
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
  if p_invoice_id is null or p_amount is null or p_amount<=0 or p_amount>99999999999999
    or p_amount<>round(p_amount,2) or upper(coalesce(p_currency_code,'')) !~ '^[A-Z]{3}$'
    or p_payment_date is null or coalesce(p_method,'') not in ('bank_transfer','cash','card','upi','cheque','other')
    or coalesce(length(p_reference),0)>120 or coalesce(length(p_notes),0)>1000 or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_payment');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.main_workspace_invoice_payments
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.invoice_id<>p_invoice_id or v_existing.amount<>p_amount
      or v_existing.currency_code<>upper(p_currency_code) or v_existing.method<>p_method
      or v_existing.payment_date<>p_payment_date or v_existing.reference<>btrim(coalesce(p_reference,''))
      or v_existing.notes<>btrim(coalesce(p_notes,'')) then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    select * into v_invoice from public.invoices where id=p_invoice_id and workspace_id=p_workspace_id;
    select greatest(0,coalesce((select sum(amount) from public.main_workspace_invoice_payments where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0)
      -coalesce((select sum(amount) from public.main_workspace_invoice_payment_reversals where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0))
      into v_paid;
    return jsonb_build_object('ok',true,'duplicate',true,'payment',to_jsonb(v_existing),
      'amount_paid',v_paid,'outstanding_amount',greatest(0,v_invoice.total-v_paid),'invoice_status',v_invoice.status);
  end if;
  select * into v_invoice from public.invoices where id=p_invoice_id and workspace_id=p_workspace_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  if v_invoice.is_draft or lower(coalesce(v_invoice.status,'')) in ('draft','cancelled','canceled','void') then
    return jsonb_build_object('ok',false,'reason','invoice_not_payable');
  end if;
  if upper(v_invoice.currency)<>upper(p_currency_code) then return jsonb_build_object('ok',false,'reason','currency_mismatch'); end if;
  select greatest(0,coalesce((select sum(amount) from public.main_workspace_invoice_payments where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0)
    -coalesce((select sum(amount) from public.main_workspace_invoice_payment_reversals where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0))
    into v_paid;
  v_outstanding:=greatest(0,round(v_invoice.total-v_paid,4));
  if v_outstanding<=0 then return jsonb_build_object('ok',false,'reason','invoice_already_paid'); end if;
  if p_amount>v_outstanding then return jsonb_build_object('ok',false,'reason','payment_exceeds_outstanding','outstanding_amount',v_outstanding); end if;
  insert into public.main_workspace_invoice_payments(
    workspace_id,invoice_id,amount,currency_code,payment_date,method,reference,notes,idempotency_key,recorded_by
  ) values(p_workspace_id,p_invoice_id,p_amount,upper(p_currency_code),p_payment_date,p_method,
    btrim(coalesce(p_reference,'')),btrim(coalesce(p_notes,'')),p_idempotency_key,v_user) returning * into v_payment;
  v_next_paid:=round(v_paid+p_amount,4);
  v_outstanding:=greatest(0,round(v_invoice.total-v_next_paid,4));
  v_status:=case when v_outstanding=0 then 'Paid' else 'Pending' end;
  update public.invoices set status=v_status,updated_at=now() where id=p_invoice_id and workspace_id=p_workspace_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales.invoice_payment_recorded','invoice',p_invoice_id::text,
    jsonb_build_object('payment_id',v_payment.id,'invoice_number',v_invoice.number,'amount',p_amount,
      'currency_code',upper(p_currency_code),'method',p_method,'amount_paid',v_next_paid,'outstanding_amount',v_outstanding));
  return jsonb_build_object('ok',true,'duplicate',false,'payment',to_jsonb(v_payment),
    'amount_paid',v_next_paid,'outstanding_amount',v_outstanding,'invoice_status',v_status);
end;
$function$;

create or replace function public.main_workspace_reverse_invoice_payment(
  p_workspace_id text,p_payment_id uuid,p_amount numeric,p_reversal_date date,p_reason text,
  p_reference text,p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_payment public.main_workspace_invoice_payments%rowtype;
  v_invoice public.invoices%rowtype;
  v_existing public.main_workspace_invoice_payment_reversals%rowtype;
  v_reversed numeric(18,4);
  v_net_paid numeric(18,4);
  v_outstanding numeric(18,4);
  v_status text;
  v_reversal public.main_workspace_invoice_payment_reversals%rowtype;
begin
  if v_user is null or p_workspace_id is null
    or not public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'accountant'::public.app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_payment_id is null or p_amount is null or p_amount<=0 or p_amount>99999999999999
    or p_amount<>round(p_amount,2) or p_reversal_date is null
    or length(btrim(coalesce(p_reason,'')))<5 or length(p_reason)>1000
    or length(coalesce(p_reference,''))>120 or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_reversal');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':reversal:'||p_idempotency_key::text,0));
  select * into v_existing from public.main_workspace_invoice_payment_reversals
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.payment_id<>p_payment_id or v_existing.amount<>p_amount
      or v_existing.reason<>btrim(p_reason) or v_existing.reference<>btrim(coalesce(p_reference,'')) or v_existing.reversal_date<>p_reversal_date then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'reversal',to_jsonb(v_existing));
  end if;
  select * into v_payment from public.main_workspace_invoice_payments
    where workspace_id=p_workspace_id and id=p_payment_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','payment_not_found'); end if;
  select * into v_invoice from public.invoices
    where workspace_id=p_workspace_id and id=v_payment.invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select coalesce(sum(amount),0) into v_reversed
    from public.main_workspace_invoice_payment_reversals
    where workspace_id=p_workspace_id and payment_id=p_payment_id;
  if p_amount>v_payment.amount-v_reversed then
    return jsonb_build_object('ok',false,'reason','reversal_exceeds_unreversed_payment',
      'remaining_reversible',greatest(0,v_payment.amount-v_reversed));
  end if;
  insert into public.main_workspace_invoice_payment_reversals(
    workspace_id,invoice_id,payment_id,amount,currency_code,reversal_date,reason,reference,idempotency_key,reversed_by
  ) values(p_workspace_id,v_payment.invoice_id,p_payment_id,p_amount,v_payment.currency_code,p_reversal_date,
    btrim(p_reason),btrim(coalesce(p_reference,'')),p_idempotency_key,v_user) returning * into v_reversal;
  select greatest(0,
    coalesce((select sum(amount) from public.main_workspace_invoice_payments where workspace_id=p_workspace_id and invoice_id=v_payment.invoice_id),0)
    -coalesce((select sum(amount) from public.main_workspace_invoice_payment_reversals where workspace_id=p_workspace_id and invoice_id=v_payment.invoice_id),0))
    into v_net_paid;
  v_outstanding:=greatest(0,round(v_invoice.total-v_net_paid,4));
  v_status:=case when v_outstanding=0 then 'Paid' else 'Pending' end;
  update public.invoices set status=v_status,updated_at=now()
    where workspace_id=p_workspace_id and id=v_payment.invoice_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales.invoice_payment_reversed','invoice',v_payment.invoice_id::text,
    jsonb_build_object('payment_id',p_payment_id,'reversal_id',v_reversal.id,'amount',p_amount,
      'currency_code',v_payment.currency_code,'reason',btrim(p_reason),'amount_paid',v_net_paid,'outstanding_amount',v_outstanding));
  return jsonb_build_object('ok',true,'duplicate',false,'reversal',to_jsonb(v_reversal),
    'amount_paid',v_net_paid,'outstanding_amount',v_outstanding,'invoice_status',v_status);
end;
$function$;

revoke all on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,date,text,text,text,uuid) from public,anon;
grant execute on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,date,text,text,text,uuid) to authenticated;
revoke all on function public.main_workspace_reverse_invoice_payment(text,uuid,numeric,date,text,text,uuid) from public,anon;
grant execute on function public.main_workspace_reverse_invoice_payment(text,uuid,numeric,date,text,text,uuid) to authenticated;

create or replace function public.main_workspace_list_bank_payment_invoices(p_workspace_id text)
returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'invoice_number',i.number,
  'client_name',coalesce(to_jsonb(i)->>'client_name',to_jsonb(i)->>'customer_name',''),
  'currency_code',upper(i.currency),'total_minor',round(i.total*100)::bigint,
  'amount_paid_minor',round(greatest(0,coalesce(p.receipts,0)-coalesce(r.reversed,0))*100)::bigint,
  'outstanding_minor',round(greatest(0,i.total-coalesce(p.receipts,0)+coalesce(r.reversed,0))*100)::bigint,
  'due_date',i.due_date) order by i.due_date nulls last,i.created_at desc),'[]'::jsonb)
 into v_rows
 from public.invoices i
 left join lateral (select sum(amount) receipts from public.main_workspace_invoice_payments where workspace_id=i.workspace_id and invoice_id=i.id) p on true
 left join lateral (select sum(amount) reversed from public.main_workspace_invoice_payment_reversals where workspace_id=i.workspace_id and invoice_id=i.id) r on true
 where i.workspace_id=p_workspace_id and not coalesce(i.is_draft,true)
  and lower(coalesce(i.status,'')) not in ('paid','cancelled','canceled','void','draft')
  and i.total>coalesce(p.receipts,0)-coalesce(r.reversed,0);
 return jsonb_build_object('ok',true,'invoices',v_rows);
end;
$function$;

revoke all on function public.main_workspace_list_bank_payment_invoices(text) from public,anon;
grant execute on function public.main_workspace_list_bank_payment_invoices(text) to authenticated;

commit;
