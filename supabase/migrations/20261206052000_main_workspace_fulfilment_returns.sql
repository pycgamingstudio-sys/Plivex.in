begin;

create table public.sales_fulfilment_returns (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  fulfilment_id uuid not null,
  credit_note_id uuid not null references public.credit_debit_notes(id) on delete restrict,
  journal_id uuid not null references public.journal_entries(id) on delete restrict,
  idempotency_key uuid not null,
  request_fingerprint text not null,
  tax_amount numeric(18,2) not null check (tax_amount >= 0),
  reason text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id,fulfilment_id) references public.sales_fulfilments(workspace_id,id) on delete restrict,
  unique (workspace_id,credit_note_id),
  unique (workspace_id,idempotency_key)
);

alter table public.sales_fulfilment_lines
  add column returned_quantity numeric(20,6) not null default 0
  check (returned_quantity between 0 and delivered_quantity);

alter table public.sales_fulfilment_returns enable row level security;
revoke all on public.sales_fulfilment_returns from public,anon,authenticated;
grant select on public.sales_fulfilment_returns to service_role;
create policy sales_fulfilment_returns_deny_client on public.sales_fulfilment_returns
  for all to anon,authenticated using (false) with check (false);

create function public.main_workspace_record_fulfilment_return(
  p_workspace_id text,p_fulfilment_id uuid,p_credit_note_number text,p_items jsonb,
  p_tax_amount numeric,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
set plivex.inventory_movement_type=''
set plivex.inventory_reason=''
set plivex.inventory_source_type=''
set plivex.inventory_source_id=''
set plivex.inventory_idempotency_key=''
set plivex.inventory_request_fingerprint=''
set plivex.inventory_effective_at=''
as $$
declare
  v_user uuid := auth.uid();
  v_fingerprint text;
  v_return public.sales_fulfilment_returns%rowtype;
  v_note public.credit_debit_notes%rowtype;
  v_invoice public.invoices%rowtype;
  v_header public.sales_fulfilments%rowtype;
  v_line public.sales_fulfilment_lines%rowtype;
  v_item jsonb;
  v_items jsonb;
  v_quantity numeric;
  v_entry_id uuid;
  v_original_tax numeric;
  v_original_revenue numeric;
  v_returned_tax numeric;
  v_returned_revenue numeric;
  v_receivable_account uuid;
  v_revenue_account uuid;
  v_tax_account uuid;
  v_result jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])
    or not public.main_workspace_user_has_permission(p_workspace_id,v_user,'ledger.post')
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_user,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_idempotency_key is null or p_tax_amount is null or not (p_tax_amount between 0 and 9999999999999999)
    or p_tax_amount<>round(p_tax_amount,2) or coalesce(length(btrim(p_credit_note_number)),0) not between 1 and 100
    or coalesce(length(btrim(p_reason)),0) not between 5 and 500 or jsonb_typeof(p_items) is distinct from 'array' then
    return jsonb_build_object('ok',false,'reason','invalid_customer_return');
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 or exists (
    select 1 from jsonb_array_elements(p_items) x
    where coalesce(x->>'line_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(x->>'quantity','') !~ '^[0-9]{1,14}(\.[0-9]{1,6})?$'
  ) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  select jsonb_agg(jsonb_build_object('line_id',(x->>'line_id')::uuid,'quantity',trim_scale((x->>'quantity')::numeric))
    order by (x->>'line_id')::uuid) into v_items from jsonb_array_elements(p_items) x;
  if jsonb_array_length(v_items)<>(select count(distinct x->>'line_id') from jsonb_array_elements(v_items) x)
    or exists (select 1 from jsonb_array_elements(v_items) x where (x->>'quantity')::numeric<=0) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_fulfilment_id,btrim(p_credit_note_number),v_items,
    trim_scale(p_tax_amount),btrim(p_reason))::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':fulfilment-return:'||p_idempotency_key::text,0));
  select * into v_return from public.sales_fulfilment_returns
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_return.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'return_id',v_return.id,'journal_id',v_return.journal_id);
  end if;

  select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and note_number=btrim(p_credit_note_number)
    and note_type='credit' and status='issued' for share;
  if not found or v_note.amount<=0 or v_note.amount<>round(v_note.amount,2) or p_tax_amount>v_note.amount then
    return jsonb_build_object('ok',false,'reason','issued_credit_note_required');
  end if;
  select * into v_invoice from public.invoices where workspace_id=p_workspace_id and id=v_note.invoice_id
    and fulfilment_id=p_fulfilment_id and not is_draft and lower(status) not in ('draft','cancelled','void') for update;
  if not found or v_invoice.currency is distinct from v_note.currency_code then
    return jsonb_build_object('ok',false,'reason','credit_note_invoice_not_linked');
  end if;
  if exists (select 1 from public.sales_fulfilment_returns where workspace_id=p_workspace_id and credit_note_id=v_note.id) then
    return jsonb_build_object('ok',false,'reason','credit_note_already_returned');
  end if;
  select * into v_header from public.sales_fulfilments where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
  if not found or v_header.status not in ('delivered','closed') then
    return jsonb_build_object('ok',false,'reason','fulfilment_not_delivered');
  end if;

  -- Use the original posted accounts and amounts, including historical chart versions.
  select
    max(a.id::text) filter(where a.code='1100' and l.debit>0)::uuid,
    max(a.id::text) filter(where a.code='4000' and l.credit>0)::uuid,
    max(a.id::text) filter(where a.code='2100' and l.credit>0)::uuid,
    coalesce(sum(l.credit) filter(where a.code='4000'),0),
    coalesce(sum(l.credit) filter(where a.code='2100'),0)
  into v_receivable_account,v_revenue_account,v_tax_account,v_original_revenue,v_original_tax
  from public.journal_entries j
  join public.journal_entry_lines l on l.workspace_id=j.workspace_id and l.entry_id=j.id
  join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
  where j.workspace_id=p_workspace_id and j.source_type='invoice_issued' and j.source_id=v_invoice.id::text and j.status='posted';
  select coalesce(sum(r.tax_amount),0),coalesce(sum(n.amount-r.tax_amount),0)
    into v_returned_tax,v_returned_revenue
  from public.sales_fulfilment_returns r join public.credit_debit_notes n on n.id=r.credit_note_id
  where r.workspace_id=p_workspace_id and n.invoice_id=v_invoice.id;
  if v_receivable_account is null or v_returned_tax+p_tax_amount>v_original_tax
    or v_returned_revenue+v_note.amount-p_tax_amount>v_original_revenue then
    return jsonb_build_object('ok',false,'reason','credit_exceeds_original_tax_or_revenue');
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_quantity:=(v_item->>'quantity')::numeric;
    select * into v_line from public.sales_fulfilment_lines where workspace_id=p_workspace_id
      and fulfilment_id=p_fulfilment_id and id=(v_item->>'line_id')::uuid;
    if not found or v_line.returned_quantity+v_quantity>v_line.delivered_quantity then
      return jsonb_build_object('ok',false,'reason','return_exceeds_delivered_quantity');
    end if;
  end loop;

  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,
    source_type,source_id,status,idempotency_key,request_fingerprint,created_by)
  values(p_workspace_id,'RETURN-'||v_note.id,current_date,'Customer return · '||v_note.note_number,
    v_note.currency_code,'customer_return',v_note.id::text,'draft',md5('fulfilment-return-journal:'||v_note.id)::uuid,
    v_fingerprint,v_user)
  returning id into v_entry_id;
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
    select p_workspace_id,v_entry_id,account_id,debit,credit
    from (values (v_receivable_account,0::numeric,v_note.amount),
      (v_revenue_account,v_note.amount-p_tax_amount,0::numeric),
      (v_tax_account,p_tax_amount,0::numeric)) lines(account_id,debit,credit)
    where debit>0 or credit>0;
  v_result:=public.main_workspace_post_journal_entry(p_workspace_id,v_entry_id);
  if v_result->>'ok' is distinct from 'true' then
    raise exception using errcode='23514',message='customer_return_journal_failed',detail=v_result->>'reason';
  end if;
  insert into public.sales_fulfilment_returns(workspace_id,fulfilment_id,credit_note_id,journal_id,
    idempotency_key,request_fingerprint,tax_amount,reason,created_by)
  values(p_workspace_id,p_fulfilment_id,v_note.id,v_entry_id,p_idempotency_key,v_fingerprint,
    p_tax_amount,btrim(p_reason),v_user) returning * into v_return;

  for v_line in select l.* from public.sales_fulfilment_lines l
    join jsonb_array_elements(v_items) x on l.id=(x->>'line_id')::uuid
    where l.workspace_id=p_workspace_id and l.fulfilment_id=p_fulfilment_id order by l.stock_id
  loop
    select (x->>'quantity')::numeric into v_quantity from jsonb_array_elements(v_items) x where (x->>'line_id')::uuid=v_line.id;
    perform 1 from public.stock where workspace_id=p_workspace_id and id=v_line.stock_id and warehouse_id=v_header.warehouse_id for update;
    if not found then raise exception using errcode='23514',message='return_stock_location_mismatch'; end if;
    v_result:=public.main_workspace_post_inventory_movement(p_workspace_id,v_line.stock_id,'customer_return',
      v_quantity,btrim(p_reason),'sales_fulfilment_return',v_return.id::text,transaction_timestamp(),
      md5('fulfilment-return-stock:'||v_return.id||':'||v_line.id)::uuid);
    if v_result->>'ok' is distinct from 'true' then
      raise exception using errcode='23514',message='customer_return_restock_failed',detail=v_result->>'reason';
    end if;
    update public.sales_fulfilment_lines set returned_quantity=returned_quantity+v_quantity,updated_at=now()
      where workspace_id=p_workspace_id and id=v_line.id;
  end loop;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'fulfilment.customer_return','sales_fulfilment',p_fulfilment_id::text,
      jsonb_build_object('return_id',v_return.id,'credit_note_id',v_note.id,'journal_id',v_entry_id,'items',v_items));
  return jsonb_build_object('ok',true,'return_id',v_return.id,'journal_id',v_entry_id);
end;
$$;

revoke all on function public.main_workspace_record_fulfilment_return(text,uuid,text,jsonb,numeric,text,uuid) from public,anon;
grant execute on function public.main_workspace_record_fulfilment_return(text,uuid,text,jsonb,numeric,text,uuid) to authenticated;

create or replace function public.main_workspace_list_fulfilments(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  v_user uuid:=auth.uid();
  v_records jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',f.id,'reference',f.source_document_id,'warehouse',w.name,'status',f.status,
    'lines',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',l.id,'stock_name',s.name,'ordered',l.ordered_quantity,'reserved',l.reserved_quantity,
      'backorder',l.backorder_quantity,'dispatched',l.dispatched_quantity,'delivered',l.delivered_quantity,'returned',l.returned_quantity
    ) order by l.id),'[]'::jsonb)
    from public.sales_fulfilment_lines l join public.stock s on s.workspace_id=l.workspace_id and s.id=l.stock_id
    where l.workspace_id=p_workspace_id and l.fulfilment_id=f.id)
  ) order by f.created_at desc,f.id),'[]'::jsonb) into v_records
  from (select * from public.sales_fulfilments where workspace_id=p_workspace_id
    order by created_at desc,id limit 100) f
  join public.warehouses w on w.workspace_id=f.workspace_id and w.id=f.warehouse_id;
  return jsonb_build_object('ok',true,'fulfilments',v_records);
end;
$$;

commit;
