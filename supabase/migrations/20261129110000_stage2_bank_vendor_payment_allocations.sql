-- Stage 2: allocate bank debits to supplier bills, including dated FX snapshots.
begin;

create table if not exists public.bank_transaction_purchase_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  transaction_id uuid not null,
  global_workspace_id uuid not null,
  purchase_bill_id uuid not null,
  purchase_payment_id uuid not null references global.purchase_bill_payments(id) on delete restrict,
  amount_minor bigint not null check(amount_minor>0),
  base_amount_minor bigint not null check(base_amount_minor>0),
  currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
  base_currency_code text not null check(base_currency_code ~ '^[A-Z]{3}$'),
  fx_rate_numerator bigint not null check(fx_rate_numerator>0),
  fx_rate_denominator bigint not null check(fx_rate_denominator>0),
  fx_rate_date date not null,
  fx_rate_source text not null,
  idempotency_key uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(workspace_id,idempotency_key),
  unique(purchase_payment_id),
  foreign key(workspace_id,transaction_id)
    references public.bank_statement_transactions(workspace_id,id) on delete restrict,
  foreign key(global_workspace_id,purchase_bill_id)
    references global.purchase_bills(workspace_id,id) on delete restrict
);

create index if not exists bank_transaction_purchase_allocations_txn_idx
  on public.bank_transaction_purchase_payment_allocations(workspace_id,transaction_id);
create index if not exists bank_transaction_purchase_allocations_bill_idx
  on public.bank_transaction_purchase_payment_allocations(global_workspace_id,purchase_bill_id);

alter table public.bank_transaction_purchase_payment_allocations enable row level security;
drop policy if exists bank_transaction_purchase_payment_allocations_read on public.bank_transaction_purchase_payment_allocations;
create policy bank_transaction_purchase_payment_allocations_read
  on public.bank_transaction_purchase_payment_allocations for select to authenticated
  using(public.has_ws_role(workspace_id,array['admin'::app_role,'accountant'::app_role]));
revoke insert,update,delete on public.bank_transaction_purchase_payment_allocations from anon,authenticated;
grant select on public.bank_transaction_purchase_payment_allocations to authenticated;

create or replace function public.main_workspace_list_bank_allocation_bills(p_workspace_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,global as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',b.id,'supplier_id',b.supplier_id,'supplier_name',coalesce(s.name,''),
  'currency_code',b.currency_code,'base_currency_code',b.base_currency_code,
  'total_minor',b.total_minor,'amount_paid_minor',b.amount_paid_minor,
  'outstanding_minor',b.total_minor-b.amount_paid_minor,'purchase_date',b.purchase_date
 ) order by b.due_date nulls last,b.purchase_date),'[]'::jsonb)
 into v_rows
 from global.purchase_bills b
 left join global.suppliers s on s.workspace_id=b.workspace_id and s.id=b.supplier_id
 where b.workspace_id=p_workspace_id::uuid
   and lower(coalesce(b.status,'')) not in ('draft','cancelled','canceled','void','paid')
   and b.total_minor>b.amount_paid_minor;
 return jsonb_build_object('ok',true,'bills',v_rows);
end;$function$;

create or replace function public.main_workspace_allocate_bank_debit_to_supplier_bill(
 p_workspace_id text,p_transaction_id uuid,p_purchase_bill_id uuid,
 p_amount_minor bigint,p_idempotency_key uuid,p_notes text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,global as $function$
declare
 v_user uuid:=auth.uid();v_tx public.bank_statement_transactions%rowtype;
 v_bill global.purchase_bills%rowtype;v_existing public.bank_transaction_purchase_payment_allocations%rowtype;
 v_allocated bigint;v_tx_minor bigint;v_rate numeric;v_num bigint;v_den bigint;
 v_rate_date date;v_rate_source text;v_base_minor bigint;v_result jsonb;
 v_payment_id uuid;v_currency text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_transaction_id is null or p_purchase_bill_id is null or p_amount_minor is null or p_amount_minor<=0
  or p_idempotency_key is null or coalesce(length(p_notes),0)>1000 then
  return jsonb_build_object('ok',false,'reason','invalid_allocation');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':vendor-allocation:'||p_idempotency_key::text,0));
 select * into v_existing from public.bank_transaction_purchase_payment_allocations
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
 if found then
  if v_existing.transaction_id<>p_transaction_id or v_existing.purchase_bill_id<>p_purchase_bill_id
   or v_existing.amount_minor<>p_amount_minor then
   return jsonb_build_object('ok',false,'reason','idempotency_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'allocation',to_jsonb(v_existing));
 end if;
 select * into v_tx from public.bank_statement_transactions
  where workspace_id=p_workspace_id and id=p_transaction_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','transaction_not_found'); end if;
 if v_tx.direction<>'debit' then return jsonb_build_object('ok',false,'reason','debit_transaction_required'); end if;
 if v_tx.status='excluded' then return jsonb_build_object('ok',false,'reason','transaction_excluded'); end if;
 v_currency:=upper(v_tx.currency_code);
 v_tx_minor:=round(v_tx.amount*100)::bigint;
 select coalesce(sum(amount_minor),0) into v_allocated
  from public.bank_transaction_purchase_payment_allocations
  where workspace_id=p_workspace_id and transaction_id=p_transaction_id;
 if p_amount_minor>v_tx_minor-v_allocated then
  return jsonb_build_object('ok',false,'reason','allocation_exceeds_unallocated_bank_amount',
   'available_minor',greatest(0,v_tx_minor-v_allocated));
 end if;
 select * into v_bill from global.purchase_bills
  where workspace_id=p_workspace_id::uuid and id=p_purchase_bill_id for update;
 if not found or lower(coalesce(v_bill.status,'')) in ('draft','cancelled','canceled','void','paid') then
  return jsonb_build_object('ok',false,'reason','purchase_not_payable');
 end if;
 if v_bill.currency_code<>v_currency then return jsonb_build_object('ok',false,'reason','currency_mismatch'); end if;
 if v_tx.transaction_date<v_bill.purchase_date then return jsonb_build_object('ok',false,'reason','invalid_payment_date'); end if;
 if v_bill.currency_code=v_bill.base_currency_code then
  v_num:=1;v_den:=1;v_rate_date:=v_tx.transaction_date;v_rate_source:='same_currency';
 else
  select rate,effective_date,source into v_rate,v_rate_date,v_rate_source
   from public.workspace_fx_rates
   where workspace_id=p_workspace_id and from_currency=v_bill.currency_code
    and to_currency=v_bill.base_currency_code and effective_date<=v_tx.transaction_date
   order by effective_date desc,created_at desc limit 1;
  if not found then return jsonb_build_object('ok',false,'reason','missing_fx_rate'); end if;
  v_den:=100000000;v_num:=round(v_rate*v_den)::bigint;
 end if;
 v_base_minor:=round(p_amount_minor::numeric*v_num/v_den)::bigint;
 if v_base_minor<=0 then return jsonb_build_object('ok',false,'reason','invalid_fx_conversion'); end if;
 v_result:=public.global_record_purchase_payment(
  v_user,p_workspace_id::uuid,p_purchase_bill_id,p_amount_minor,v_currency,
  v_base_minor,v_num,v_den,v_rate_date,v_rate_source,v_tx.transaction_date,
  'bank_transfer',v_tx.reference,p_idempotency_key
 );
 if coalesce((v_result->>'ok')::boolean,false) is not true then return v_result; end if;
 v_payment_id:=(v_result->'payment'->>'id')::uuid;
 insert into public.bank_transaction_purchase_payment_allocations(
  workspace_id,transaction_id,global_workspace_id,purchase_bill_id,purchase_payment_id,
  amount_minor,base_amount_minor,currency_code,base_currency_code,
  fx_rate_numerator,fx_rate_denominator,fx_rate_date,fx_rate_source,
  idempotency_key,created_by
 ) values(p_workspace_id,p_transaction_id,p_workspace_id::uuid,p_purchase_bill_id,v_payment_id,
  p_amount_minor,v_base_minor,v_currency,v_bill.base_currency_code,
  v_num,v_den,v_rate_date,v_rate_source,p_idempotency_key,v_user);
 select coalesce(sum(amount_minor),0) into v_allocated
  from public.bank_transaction_purchase_payment_allocations
  where workspace_id=p_workspace_id and transaction_id=p_transaction_id;
 update public.bank_statement_transactions
  set status=case when v_allocated>=v_tx_minor then 'matched' else 'partially_matched' end
  where workspace_id=p_workspace_id and id=p_transaction_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'bank.transaction_supplier_payment_allocated','bank_statement_transaction',p_transaction_id::text,
  jsonb_build_object('purchase_bill_id',p_purchase_bill_id,'purchase_payment_id',v_payment_id,
   'amount_minor',p_amount_minor,'base_amount_minor',v_base_minor,'currency_code',v_currency,
   'base_currency_code',v_bill.base_currency_code,'fx_rate_numerator',v_num,'fx_rate_denominator',v_den));
 return jsonb_build_object('ok',true,'payment',v_result->'payment','purchase_bill',v_result->'purchase_bill',
  'allocated_minor',p_amount_minor,'remaining_bank_minor',greatest(0,v_tx_minor-v_allocated));
end;$function$;

revoke all on function public.main_workspace_list_bank_allocation_bills(text) from public,anon;
revoke all on function public.main_workspace_allocate_bank_debit_to_supplier_bill(text,uuid,uuid,bigint,uuid,text) from public,anon;
grant execute on function public.main_workspace_list_bank_allocation_bills(text) to authenticated;
grant execute on function public.main_workspace_allocate_bank_debit_to_supplier_bill(text,uuid,uuid,bigint,uuid,text) to authenticated;

commit;
