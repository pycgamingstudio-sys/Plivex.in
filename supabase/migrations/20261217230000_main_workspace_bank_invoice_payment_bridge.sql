-- Connect imported bank credits to the canonical Main Workspace invoice receipt ledger.
begin;

-- Existing bank allocation routines already use partially_matched; permit that state explicitly.
create unique index if not exists bank_statement_transactions_workspace_id_id_uq
  on public.bank_statement_transactions(workspace_id,id);
alter table public.bank_statement_transactions
  drop constraint if exists bank_statement_transactions_status_check;
alter table public.bank_statement_transactions
  add constraint bank_statement_transactions_status_check
  check(status in ('unmatched','suggested','matched','partially_matched','excluded'));

create table if not exists public.main_workspace_bank_invoice_allocations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  transaction_id uuid not null,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  invoice_payment_id uuid not null unique references public.main_workspace_invoice_payments(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  idempotency_key uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,idempotency_key),
  foreign key(workspace_id,transaction_id)
    references public.bank_statement_transactions(workspace_id,id) on delete restrict
);

create index if not exists main_workspace_bank_invoice_allocations_txn_idx
  on public.main_workspace_bank_invoice_allocations(workspace_id,transaction_id);
create index if not exists main_workspace_bank_invoice_allocations_invoice_idx
  on public.main_workspace_bank_invoice_allocations(workspace_id,invoice_id);

alter table public.main_workspace_bank_invoice_allocations enable row level security;
drop policy if exists main_workspace_bank_invoice_allocations_read on public.main_workspace_bank_invoice_allocations;
create policy main_workspace_bank_invoice_allocations_read
  on public.main_workspace_bank_invoice_allocations for select to authenticated
  using (public.has_ws_role(workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]));
revoke all on public.main_workspace_bank_invoice_allocations from public,anon,authenticated;
grant select on public.main_workspace_bank_invoice_allocations to authenticated;
grant all on public.main_workspace_bank_invoice_allocations to service_role;

create or replace function public.main_workspace_list_bank_payment_invoices(p_workspace_id text)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_rows jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,
    'invoice_number',i.number,
    'client_name',coalesce(to_jsonb(i)->>'client_name',to_jsonb(i)->>'customer_name',''),
    'currency_code',upper(i.currency),
    'total_minor',round(i.total*100)::bigint,
    'amount_paid_minor',round(coalesce(p.paid,0)*100)::bigint,
    'outstanding_minor',round(greatest(0,i.total-coalesce(p.paid,0))*100)::bigint,
    'due_date',i.due_date
  ) order by i.due_date nulls last,i.created_at desc),'[]'::jsonb)
  into v_rows
  from public.invoices i
  left join lateral (
    select sum(pay.amount) as paid
    from public.main_workspace_invoice_payments pay
    where pay.workspace_id=i.workspace_id and pay.invoice_id=i.id
  ) p on true
  where i.workspace_id=p_workspace_id
    and not coalesce(i.is_draft,true)
    and lower(coalesce(i.status,'')) not in ('paid','cancelled','canceled','void','draft')
    and i.total>coalesce(p.paid,0);
  return jsonb_build_object('ok',true,'invoices',v_rows);
end;
$function$;

create or replace function public.main_workspace_allocate_bank_credit_to_main_invoice(
  p_workspace_id text,
  p_transaction_id uuid,
  p_invoice_id uuid,
  p_amount_minor bigint,
  p_idempotency_key uuid,
  p_notes text default null
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_tx public.bank_statement_transactions%rowtype;
  v_invoice public.invoices%rowtype;
  v_existing public.main_workspace_bank_invoice_allocations%rowtype;
  v_payment_result jsonb;
  v_payment_id uuid;
  v_allocated bigint;
  v_tx_minor bigint;
  v_currency text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_transaction_id is null or p_invoice_id is null or p_amount_minor is null or p_amount_minor<=0
    or p_idempotency_key is null or coalesce(length(p_notes),0)>1000 then
    return jsonb_build_object('ok',false,'reason','invalid_allocation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.main_workspace_bank_invoice_allocations
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.transaction_id<>p_transaction_id or v_existing.invoice_id<>p_invoice_id
      or v_existing.amount_minor<>p_amount_minor then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'allocation',to_jsonb(v_existing));
  end if;

  select * into v_tx from public.bank_statement_transactions
    where workspace_id=p_workspace_id and id=p_transaction_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','transaction_not_found'); end if;
  if v_tx.direction<>'credit' then return jsonb_build_object('ok',false,'reason','credit_transaction_required'); end if;
  if v_tx.status='excluded' then return jsonb_build_object('ok',false,'reason','transaction_excluded'); end if;

  v_currency:=upper(v_tx.currency_code);
  v_tx_minor:=round(v_tx.amount*100)::bigint;
  select coalesce(sum(amount_minor),0) into v_allocated
    from public.main_workspace_bank_invoice_allocations
    where workspace_id=p_workspace_id and transaction_id=p_transaction_id;
  if p_amount_minor>v_tx_minor-v_allocated then
    return jsonb_build_object('ok',false,'reason','allocation_exceeds_unallocated_bank_amount',
      'available_minor',greatest(0,v_tx_minor-v_allocated));
  end if;

  select * into v_invoice from public.invoices
    where workspace_id=p_workspace_id and id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  if v_invoice.is_draft or lower(coalesce(v_invoice.status,'')) in ('draft','cancelled','canceled','void') then
    return jsonb_build_object('ok',false,'reason','invoice_not_payable');
  end if;
  if upper(v_invoice.currency)<>v_currency then return jsonb_build_object('ok',false,'reason','currency_mismatch'); end if;

  v_payment_result:=public.main_workspace_record_invoice_payment(
    p_workspace_id,p_invoice_id,p_amount_minor/100.0,v_currency,v_tx.transaction_date,
    'bank_transfer',coalesce(v_tx.reference,''),coalesce(nullif(btrim(p_notes),''),'Bank statement transaction '||p_transaction_id::text),
    p_idempotency_key
  );
  if coalesce((v_payment_result->>'ok')::boolean,false) is not true then
    return v_payment_result;
  end if;
  v_payment_id:=(v_payment_result->'payment'->>'id')::uuid;

  insert into public.main_workspace_bank_invoice_allocations(
    workspace_id,transaction_id,invoice_id,invoice_payment_id,amount_minor,currency_code,idempotency_key,created_by
  ) values (
    p_workspace_id,p_transaction_id,p_invoice_id,v_payment_id,p_amount_minor,v_currency,p_idempotency_key,v_user
  );

  select coalesce(sum(amount_minor),0) into v_allocated
    from public.main_workspace_bank_invoice_allocations
    where workspace_id=p_workspace_id and transaction_id=p_transaction_id;
  update public.bank_statement_transactions
    set status=case when v_allocated>=v_tx_minor then 'matched' else 'partially_matched' end,
        matched_invoice_id=null
    where workspace_id=p_workspace_id and id=p_transaction_id;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'bank.transaction_main_invoice_payment_allocated','bank_statement_transaction',p_transaction_id::text,
    jsonb_build_object('invoice_id',p_invoice_id,'invoice_payment_id',v_payment_id,
      'amount_minor',p_amount_minor,'currency_code',v_currency,'allocated_total_minor',v_allocated));
  return jsonb_build_object('ok',true,'duplicate',false,'payment',v_payment_result->'payment',
    'amount_paid',v_payment_result->'amount_paid','outstanding_amount',v_payment_result->'outstanding_amount',
    'invoice_status',v_payment_result->'invoice_status','allocated_minor',p_amount_minor,
    'remaining_bank_minor',greatest(0,v_tx_minor-v_allocated),
    'transaction_status',case when v_allocated>=v_tx_minor then 'matched' else 'partially_matched' end);
end;
$function$;

revoke all on function public.main_workspace_list_bank_payment_invoices(text) from public,anon;
grant execute on function public.main_workspace_list_bank_payment_invoices(text) to authenticated;
revoke all on function public.main_workspace_allocate_bank_credit_to_main_invoice(text,uuid,uuid,bigint,uuid,text) from public,anon;
grant execute on function public.main_workspace_allocate_bank_credit_to_main_invoice(text,uuid,uuid,bigint,uuid,text) to authenticated;

commit;
