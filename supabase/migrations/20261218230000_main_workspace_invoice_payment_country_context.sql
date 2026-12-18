begin;

alter table public.main_workspace_invoice_payments add column if not exists country_code text;
update public.main_workspace_invoice_payments p
set country_code=coalesce(
  (select upper(nullif(btrim(ws.country_code),'')) from public.workspace_settings ws where ws.workspace_id=p.workspace_id),
  case upper(p.currency_code) when 'GBP' then 'GB' when 'USD' then 'US' when 'AUD' then 'AU' when 'CAD' then 'CA' when 'AED' then 'AE' when 'SGD' then 'SG' else 'IN' end
)
where country_code is null or country_code !~ '^[A-Z]{2}$';
alter table public.main_workspace_invoice_payments alter column country_code set not null;
alter table public.main_workspace_invoice_payments
  drop constraint if exists main_workspace_invoice_payments_country_code_check;
alter table public.main_workspace_invoice_payments
  add constraint main_workspace_invoice_payments_country_code_check check(country_code ~ '^[A-Z]{2}$');

create or replace function public.main_workspace_record_invoice_payment(
  p_workspace_id text,
  p_invoice_id uuid,
  p_amount numeric,
  p_currency_code text,
  p_country_code text,
  p_payment_date date,
  p_method text,
  p_reference text,
  p_notes text,
  p_idempotency_key uuid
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
    or p_amount<>round(p_amount,2)
    or upper(coalesce(p_currency_code,'')) !~ '^[A-Z]{3}$'
    or upper(coalesce(p_country_code,'')) !~ '^[A-Z]{2}$'
    or p_payment_date is null
    or coalesce(p_method,'') not in ('bank_transfer','cash','card','upi','cheque','other')
    or coalesce(length(p_reference),0)>120 or coalesce(length(p_notes),0)>1000
    or p_idempotency_key is null then
    return jsonb_build_object('ok',false,'reason','invalid_payment');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.main_workspace_invoice_payments
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.invoice_id<>p_invoice_id or v_existing.amount<>p_amount
      or v_existing.currency_code<>upper(p_currency_code) or v_existing.country_code<>upper(p_country_code)
      or v_existing.method<>p_method or v_existing.payment_date<>p_payment_date
      or v_existing.reference<>btrim(coalesce(p_reference,'')) or v_existing.notes<>btrim(coalesce(p_notes,'')) then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    select * into v_invoice from public.invoices where id=p_invoice_id and workspace_id=p_workspace_id;
    select greatest(0,
      coalesce((select sum(amount) from public.main_workspace_invoice_payments where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0)
      - coalesce((select sum(amount) from public.main_workspace_invoice_payment_reversals where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0))
      into v_paid;
    return jsonb_build_object('ok',true,'duplicate',true,'payment',to_jsonb(v_existing),
      'amount_paid',v_paid,'outstanding_amount',greatest(0,v_invoice.total-v_paid),'invoice_status',v_invoice.status);
  end if;

  select * into v_invoice from public.invoices
  where id=p_invoice_id and workspace_id=p_workspace_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found');end if;
  if lower(v_invoice.status)='paid' then return jsonb_build_object('ok',false,'reason','invoice_already_paid');end if;
  if v_invoice.is_draft or lower(coalesce(v_invoice.status,'')) in ('draft','cancelled','canceled','void') then
    return jsonb_build_object('ok',false,'reason','invoice_not_payable');
  end if;
  if upper(v_invoice.currency)<>upper(p_currency_code) then return jsonb_build_object('ok',false,'reason','currency_mismatch');end if;

  select greatest(0,
      coalesce((select sum(amount) from public.main_workspace_invoice_payments where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0)
      - coalesce((select sum(amount) from public.main_workspace_invoice_payment_reversals where workspace_id=p_workspace_id and invoice_id=p_invoice_id),0))
      into v_paid;
  v_outstanding:=greatest(0,round(v_invoice.total-v_paid,4));
  if v_outstanding<=0 then return jsonb_build_object('ok',false,'reason','invoice_already_paid');end if;
  if p_amount>v_outstanding then
    return jsonb_build_object('ok',false,'reason','payment_exceeds_outstanding','outstanding_amount',v_outstanding);
  end if;

  insert into public.main_workspace_invoice_payments(
    workspace_id,invoice_id,amount,currency_code,country_code,payment_date,method,reference,notes,idempotency_key,recorded_by
  ) values(
    p_workspace_id,p_invoice_id,p_amount,upper(p_currency_code),upper(p_country_code),p_payment_date,p_method,
    btrim(coalesce(p_reference,'')),btrim(coalesce(p_notes,'')),p_idempotency_key,v_user
  ) returning * into v_payment;

  v_next_paid:=round(v_paid+p_amount,4);
  v_outstanding:=greatest(0,round(v_invoice.total-v_next_paid,4));
  v_status:=case when v_outstanding=0 then 'Paid' else 'Pending' end;
  update public.invoices set status=v_status,updated_at=now() where id=p_invoice_id and workspace_id=p_workspace_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'sales.invoice_payment_recorded','invoice',p_invoice_id::text,
    jsonb_build_object('payment_id',v_payment.id,'invoice_number',v_invoice.number,'amount',p_amount,
      'currency_code',upper(p_currency_code),'country_code',upper(p_country_code),'method',p_method,
      'amount_paid',v_next_paid,'outstanding_amount',v_outstanding));
  return jsonb_build_object('ok',true,'duplicate',false,'payment',to_jsonb(v_payment),
    'amount_paid',v_next_paid,'outstanding_amount',v_outstanding,'invoice_status',v_status);
end;
$function$;

-- Backward-compatible wrapper for internal bank-allocation callers.
create or replace function public.main_workspace_record_invoice_payment(
  p_workspace_id text,p_invoice_id uuid,p_amount numeric,p_currency_code text,p_payment_date date,
  p_method text,p_reference text,p_notes text,p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_country text;
begin
  select upper(nullif(btrim(country_code),'')) into v_country
  from public.workspace_settings where workspace_id=p_workspace_id;
  if v_country is null or v_country !~ '^[A-Z]{2}$' then
    v_country:=case upper(coalesce(p_currency_code,'')) when 'GBP' then 'GB' when 'USD' then 'US' when 'AUD' then 'AU' when 'CAD' then 'CA' when 'AED' then 'AE' when 'SGD' then 'SG' else 'IN' end;
  end if;
  return public.main_workspace_record_invoice_payment(
    p_workspace_id,p_invoice_id,p_amount,p_currency_code,v_country,p_payment_date,p_method,p_reference,p_notes,p_idempotency_key
  );
end;
$function$;

revoke all on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,text,date,text,text,text,uuid) from public,anon;
revoke all on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,date,text,text,text,uuid) from public,anon;
grant execute on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,text,date,text,text,text,uuid) to authenticated;
grant execute on function public.main_workspace_record_invoice_payment(text,uuid,numeric,text,date,text,text,text,uuid) to authenticated;

commit;
