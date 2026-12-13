-- Stage 2: allocate bank credits to one or more customer invoices.
begin;

alter table public.bank_statement_transactions
  drop constraint if exists bank_statement_transactions_status_check;
alter table public.bank_statement_transactions
  add constraint bank_statement_transactions_status_check
  check (status = any(array['unmatched','suggested','partially_matched','matched','excluded']));

create unique index if not exists bank_statement_transactions_workspace_id_id_uidx
  on public.bank_statement_transactions(workspace_id,id);

create table if not exists public.bank_transaction_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  transaction_id uuid not null,
  global_workspace_id uuid not null,
  invoice_id uuid not null,
  invoice_payment_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  idempotency_key uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(workspace_id,idempotency_key),
  unique(invoice_payment_id),
  foreign key(workspace_id,transaction_id)
    references public.bank_statement_transactions(workspace_id,id) on delete restrict,
  foreign key(global_workspace_id,invoice_id)
    references global.invoices(workspace_id,id) on delete restrict,
  foreign key(invoice_payment_id) references global.invoice_payments(id) on delete restrict
);

create index if not exists bank_transaction_payment_allocations_txn_idx
  on public.bank_transaction_payment_allocations(workspace_id,transaction_id);
create index if not exists bank_transaction_payment_allocations_invoice_idx
  on public.bank_transaction_payment_allocations(global_workspace_id,invoice_id);

alter table public.bank_transaction_payment_allocations enable row level security;
drop policy if exists bank_transaction_payment_allocations_read on public.bank_transaction_payment_allocations;
create policy bank_transaction_payment_allocations_read on public.bank_transaction_payment_allocations
  for select to authenticated
  using (public.has_ws_role(workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]));
revoke insert,update,delete on public.bank_transaction_payment_allocations from anon,authenticated;
grant select on public.bank_transaction_payment_allocations to authenticated;


create or replace function public.main_workspace_list_bank_allocation_invoices(p_workspace_id text)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare v_user uuid:=auth.uid(); v_invoices jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,'invoice_number',i.invoice_number,'client_name',coalesce(c.name,''),
    'currency_code',i.currency_code,'total_minor',i.total_minor,
    'amount_paid_minor',i.amount_paid_minor,
    'outstanding_minor',i.total_minor-i.amount_paid_minor,
    'due_date',i.due_date
  ) order by i.due_date nulls last,i.issue_date), '[]'::jsonb)
  into v_invoices
  from global.invoices i
  left join global.clients c on c.workspace_id=i.workspace_id and c.id=i.client_id
  where i.workspace_id=p_workspace_id::uuid
    and i.status in ('issued','partially_paid','overdue')
    and i.total_minor>i.amount_paid_minor;
  return jsonb_build_object('ok',true,'invoices',v_invoices);
end;
$function$;

revoke all on function public.main_workspace_list_bank_allocation_invoices(text) from public,anon;
grant execute on function public.main_workspace_list_bank_allocation_invoices(text) to authenticated;

create or replace function public.main_workspace_allocate_bank_credit_to_invoice(
  p_workspace_id text,
  p_transaction_id uuid,
  p_invoice_id uuid,
  p_amount_minor bigint,
  p_idempotency_key uuid,
  p_notes text default null
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare
  v_user uuid:=auth.uid();
  v_tx public.bank_statement_transactions%rowtype;
  v_import public.bank_statement_imports%rowtype;
  v_invoice global.invoices%rowtype;
  v_existing public.bank_transaction_payment_allocations%rowtype;
  v_payment_result jsonb;
  v_payment_id uuid;
  v_allocated bigint;
  v_tx_minor bigint;
  v_currency text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_transaction_id is null or p_invoice_id is null or p_amount_minor is null or p_amount_minor<=0
    or p_idempotency_key is null or coalesce(length(p_notes),0)>1000 then
    return jsonb_build_object('ok',false,'reason','invalid_allocation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
  select * into v_existing from public.bank_transaction_payment_allocations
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
  select * into v_import from public.bank_statement_imports
    where workspace_id=p_workspace_id and id=v_tx.import_id;
  if not found then return jsonb_build_object('ok',false,'reason','import_not_found'); end if;
  if v_tx.direction<>'credit' then return jsonb_build_object('ok',false,'reason','credit_transaction_required'); end if;
  if v_tx.status='excluded' then return jsonb_build_object('ok',false,'reason','transaction_excluded'); end if;

  v_currency:=upper(v_tx.currency_code);
  -- All seven currently supported Plivex currencies use two minor-unit decimals.
  v_tx_minor:=round(v_tx.amount*100)::bigint;
  select coalesce(sum(amount_minor),0) into v_allocated
    from public.bank_transaction_payment_allocations
    where workspace_id=p_workspace_id and transaction_id=p_transaction_id;
  if p_amount_minor>v_tx_minor-v_allocated then
    return jsonb_build_object('ok',false,'reason','allocation_exceeds_unallocated_bank_amount',
      'available_minor',greatest(0,v_tx_minor-v_allocated));
  end if;

  select * into v_invoice from global.invoices
    where workspace_id=p_workspace_id::uuid and id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  if v_invoice.currency_code<>v_currency then return jsonb_build_object('ok',false,'reason','currency_mismatch'); end if;

  v_payment_result:=public.global_record_invoice_payment(
    v_user,p_workspace_id::uuid,p_invoice_id,p_amount_minor,v_currency,v_tx.transaction_date,
    'bank_transfer',v_tx.reference,coalesce(nullif(btrim(p_notes),''),'Bank statement transaction '||p_transaction_id::text),
    p_idempotency_key
  );
  if coalesce((v_payment_result->>'ok')::boolean,false) is not true then
    return v_payment_result;
  end if;
  v_payment_id:=(v_payment_result->'payment'->>'id')::uuid;

  insert into public.bank_transaction_payment_allocations(
    workspace_id,transaction_id,global_workspace_id,invoice_id,invoice_payment_id,
    amount_minor,currency_code,idempotency_key,created_by
  ) values(
    p_workspace_id,p_transaction_id,p_workspace_id::uuid,p_invoice_id,v_payment_id,
    p_amount_minor,v_currency,p_idempotency_key,v_user
  );

  select coalesce(sum(amount_minor),0) into v_allocated
    from public.bank_transaction_payment_allocations
    where workspace_id=p_workspace_id and transaction_id=p_transaction_id;
  update public.bank_statement_transactions
    set status=case when v_allocated>=v_tx_minor then 'matched' else 'partially_matched' end,
        matched_invoice_id=null
    where workspace_id=p_workspace_id and id=p_transaction_id;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'bank.transaction_payment_allocated','bank_statement_transaction',p_transaction_id::text,
      jsonb_build_object('invoice_id',p_invoice_id,'invoice_payment_id',v_payment_id,
        'amount_minor',p_amount_minor,'currency_code',v_currency,'allocated_total_minor',v_allocated));
  return jsonb_build_object('ok',true,'payment',v_payment_result->'payment',
    'invoice',v_payment_result->'invoice','allocated_minor',p_amount_minor,
    'remaining_bank_minor',greatest(0,v_tx_minor-v_allocated),
    'transaction_status',case when v_allocated>=v_tx_minor then 'matched' else 'partially_matched' end);
end;
$function$;

revoke all on function public.main_workspace_allocate_bank_credit_to_invoice(text,uuid,uuid,bigint,uuid,text) from public,anon;
grant execute on function public.main_workspace_allocate_bank_credit_to_invoice(text,uuid,uuid,bigint,uuid,text) to authenticated;

commit;
