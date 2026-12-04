-- Stage 2: bank match suggestions include refunds and supplier bills without auto-posting payments.
begin;

alter table public.bank_statement_transactions
  add column if not exists matched_refund_workspace_id uuid,
  add column if not exists matched_refund_id uuid,
  add column if not exists matched_purchase_bill_workspace_id uuid,
  add column if not exists matched_purchase_bill_id uuid;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.bank_statement_transactions'::regclass and conname='bank_statement_transactions_matched_refund_fkey') then
    alter table public.bank_statement_transactions
      add constraint bank_statement_transactions_matched_refund_fkey
      foreign key(matched_refund_id) references global.invoice_refunds(id) on delete restrict;
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.bank_statement_transactions'::regclass and conname='bank_statement_transactions_matched_purchase_bill_fkey') then
    alter table public.bank_statement_transactions
      add constraint bank_statement_transactions_matched_purchase_bill_fkey
      foreign key(matched_purchase_bill_id) references global.purchase_bills(id) on delete restrict;
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.bank_statement_transactions'::regclass and conname='bank_statement_transactions_matched_refund_workspace_check') then
    alter table public.bank_statement_transactions
      add constraint bank_statement_transactions_matched_refund_workspace_check
      check((matched_refund_id is null and matched_refund_workspace_id is null)
        or (matched_refund_id is not null and matched_refund_workspace_id is not null
          and matched_refund_workspace_id::text=workspace_id));
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.bank_statement_transactions'::regclass and conname='bank_statement_transactions_matched_purchase_bill_workspace_check') then
    alter table public.bank_statement_transactions
      add constraint bank_statement_transactions_matched_purchase_bill_workspace_check
      check((matched_purchase_bill_id is null and matched_purchase_bill_workspace_id is null)
        or (matched_purchase_bill_id is not null and matched_purchase_bill_workspace_id is not null
          and matched_purchase_bill_workspace_id::text=workspace_id));
  end if;
end
$constraints$;

create index if not exists bank_statement_transactions_matched_refund_idx
  on public.bank_statement_transactions(workspace_id,matched_refund_id)
  where matched_refund_id is not null;
create index if not exists bank_statement_transactions_matched_purchase_bill_idx
  on public.bank_statement_transactions(workspace_id,matched_purchase_bill_id)
  where matched_purchase_bill_id is not null;

create or replace function public.main_workspace_suggest_bank_matches(p_workspace_id text,p_import_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare
  v_user uuid:=auth.uid();
  v_workspace uuid;
  v_tx record;
  v_invoice_match uuid;
  v_expense_match uuid;
  v_refund_match uuid;
  v_bill_match uuid;
  v_invoice_candidates integer;
  v_expense_candidates integer;
  v_refund_candidates integer;
  v_bill_candidates integer;
  v_total_candidates integer;
  v_count integer:=0;
  v_amount_minor bigint;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  begin
    v_workspace:=p_workspace_id::uuid;
  exception when others then
    v_workspace:=null;
  end;

  for v_tx in
    select * from public.bank_statement_transactions
    where workspace_id=p_workspace_id and import_id=p_import_id and status='unmatched'
    for update
  loop
    v_invoice_match:=null;v_expense_match:=null;v_refund_match:=null;v_bill_match:=null;
    v_invoice_candidates:=0;v_expense_candidates:=0;v_refund_candidates:=0;v_bill_candidates:=0;
    v_amount_minor:=round(v_tx.amount*100)::bigint;

    if v_tx.direction='credit' then
      select count(*) into v_invoice_candidates
      from public.invoices
      where workspace_id=p_workspace_id and currency=v_tx.currency_code
        and not is_draft and lower(status) not in ('paid','cancelled','draft','void')
        and abs(total-v_tx.amount)<0.01
        and (v_tx.reference is null or number=v_tx.reference);
      if v_invoice_candidates=1 then
        select id into v_invoice_match
        from public.invoices
        where workspace_id=p_workspace_id and currency=v_tx.currency_code
          and not is_draft and lower(status) not in ('paid','cancelled','draft','void')
          and abs(total-v_tx.amount)<0.01
          and (v_tx.reference is null or number=v_tx.reference)
        limit 1;
      end if;
      v_total_candidates:=v_invoice_candidates;
    else
      select count(*) into v_expense_candidates
      from public.expenses
      where workspace_id=p_workspace_id and currency_code=v_tx.currency_code
        and abs(amount-v_tx.amount)<0.01
        and date between v_tx.transaction_date-7 and v_tx.transaction_date+7;
      if v_expense_candidates=1 then
        select id into v_expense_match
        from public.expenses
        where workspace_id=p_workspace_id and currency_code=v_tx.currency_code
          and abs(amount-v_tx.amount)<0.01
          and date between v_tx.transaction_date-7 and v_tx.transaction_date+7
        limit 1;
      end if;

      if v_workspace is not null then
        select count(*) into v_refund_candidates
        from global.invoice_refunds r
        where r.workspace_id=v_workspace and r.currency_code=v_tx.currency_code
          and r.amount_minor=v_amount_minor
          and r.refund_date between v_tx.transaction_date-7 and v_tx.transaction_date+7
          and (v_tx.reference is null or r.reference=v_tx.reference);
        if v_refund_candidates=1 then
          select r.id into v_refund_match
          from global.invoice_refunds r
          where r.workspace_id=v_workspace and r.currency_code=v_tx.currency_code
            and r.amount_minor=v_amount_minor
            and r.refund_date between v_tx.transaction_date-7 and v_tx.transaction_date+7
            and (v_tx.reference is null or r.reference=v_tx.reference)
          limit 1;
        end if;

        select count(*) into v_bill_candidates
        from global.purchase_bills b
        where b.workspace_id=v_workspace and b.currency_code=v_tx.currency_code
          and b.status in ('posted','partially_paid')
          and b.total_minor>b.amount_paid_minor
          and b.total_minor-b.amount_paid_minor=v_amount_minor
          and (v_tx.reference is null or b.supplier_invoice_number=v_tx.reference)
          and (b.purchase_date between v_tx.transaction_date-30 and v_tx.transaction_date+30
            or (b.due_date is not null and b.due_date between v_tx.transaction_date-30 and v_tx.transaction_date+30));
        if v_bill_candidates=1 then
          select b.id into v_bill_match
          from global.purchase_bills b
          where b.workspace_id=v_workspace and b.currency_code=v_tx.currency_code
            and b.status in ('posted','partially_paid')
            and b.total_minor>b.amount_paid_minor
            and b.total_minor-b.amount_paid_minor=v_amount_minor
            and (v_tx.reference is null or b.supplier_invoice_number=v_tx.reference)
            and (b.purchase_date between v_tx.transaction_date-30 and v_tx.transaction_date+30
              or (b.due_date is not null and b.due_date between v_tx.transaction_date-30 and v_tx.transaction_date+30))
          limit 1;
        end if;
      end if;
      v_total_candidates:=v_expense_candidates+v_refund_candidates+v_bill_candidates;
    end if;

    if v_total_candidates=1 then
      update public.bank_statement_transactions
      set matched_invoice_id=v_invoice_match,
          matched_expense_id=v_expense_match,
          matched_refund_workspace_id=case when v_refund_match is not null then v_workspace else null end,
          matched_refund_id=v_refund_match,
          matched_purchase_bill_workspace_id=case when v_bill_match is not null then v_workspace else null end,
          matched_purchase_bill_id=v_bill_match,
          status='suggested'
      where id=v_tx.id and workspace_id=p_workspace_id;
      v_count:=v_count+1;
    end if;
  end loop;
  return jsonb_build_object('ok',true,'suggestions',v_count);
end;
$function$;

create or replace function public.main_workspace_reject_bank_match(p_workspace_id text,p_transaction_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_tx public.bank_statement_transactions%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select * into v_tx
  from public.bank_statement_transactions
  where workspace_id=p_workspace_id and id=p_transaction_id
  for update;
  if not found then return jsonb_build_object('ok',false,'reason','bank_transaction_not_found'); end if;
  if v_tx.status='unmatched' and num_nonnulls(v_tx.matched_invoice_id,v_tx.matched_expense_id,v_tx.matched_refund_id,v_tx.matched_purchase_bill_id)=0 then
    return jsonb_build_object('ok',true,'duplicate',true);
  end if;
  if v_tx.status<>'suggested' then
    return jsonb_build_object('ok',false,'reason','match_not_rejectable');
  end if;
  update public.bank_statement_transactions
  set matched_invoice_id=null,matched_expense_id=null,
      matched_refund_workspace_id=null,matched_refund_id=null,
      matched_purchase_bill_workspace_id=null,matched_purchase_bill_id=null,
      status='unmatched'
  where workspace_id=p_workspace_id and id=p_transaction_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'bank.transaction_match_rejected','bank_statement_transaction',p_transaction_id::text,
    jsonb_build_object('previous_invoice_id',v_tx.matched_invoice_id,'previous_expense_id',v_tx.matched_expense_id,
      'previous_refund_id',v_tx.matched_refund_id,'previous_purchase_bill_id',v_tx.matched_purchase_bill_id));
  return jsonb_build_object('ok',true);
end;
$function$;

create or replace function public.main_workspace_confirm_bank_match(p_workspace_id text,p_transaction_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare
  v_user uuid:=auth.uid();
  v_tx public.bank_statement_transactions%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select * into v_tx
  from public.bank_statement_transactions
  where workspace_id=p_workspace_id and id=p_transaction_id
  for update;
  if not found then return jsonb_build_object('ok',false,'reason','match_suggestion_not_found'); end if;
  if num_nonnulls(v_tx.matched_invoice_id,v_tx.matched_expense_id,v_tx.matched_refund_id,v_tx.matched_purchase_bill_id)<>1 then
    return jsonb_build_object('ok',false,'reason','ambiguous_match_suggestion');
  end if;
  if v_tx.status='matched' then
    return jsonb_build_object('ok',true,'duplicate',true);
  end if;
  if v_tx.status<>'suggested' then
    return jsonb_build_object('ok',false,'reason','match_suggestion_not_found');
  end if;
  update public.bank_statement_transactions set status='matched'
  where workspace_id=p_workspace_id and id=p_transaction_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'bank.transaction_matched','bank_statement_transaction',p_transaction_id::text,
    jsonb_build_object('invoice_id',v_tx.matched_invoice_id,'expense_id',v_tx.matched_expense_id,
      'refund_id',v_tx.matched_refund_id,'purchase_bill_id',v_tx.matched_purchase_bill_id));
  return jsonb_build_object('ok',true);
end;
$function$;

revoke all on function public.main_workspace_suggest_bank_matches(text,uuid) from public,anon;
revoke all on function public.main_workspace_confirm_bank_match(text,uuid) from public,anon;
revoke all on function public.main_workspace_reject_bank_match(text,uuid) from public,anon;
grant execute on function public.main_workspace_suggest_bank_matches(text,uuid) to authenticated;
grant execute on function public.main_workspace_confirm_bank_match(text,uuid) to authenticated;
grant execute on function public.main_workspace_reject_bank_match(text,uuid) to authenticated;

commit;
