-- Stage 2: every issued supplier purchase return creates a traceable unapplied supplier credit note.
begin;

create table if not exists global.supplier_credit_notes(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references global.workspaces(id) on delete cascade,
 purchase_return_id uuid not null,
 supplier_id uuid,
 supplier_name text not null check(length(btrim(supplier_name)) between 1 and 200),
 credit_note_number text not null,
 credit_date date not null,
 currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 amount_minor bigint not null check(amount_minor>0),
 status text not null default 'issued' check(status in ('issued','void')),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(workspace_id,id),
 unique(workspace_id,purchase_return_id),
 unique(workspace_id,credit_note_number),
 foreign key(workspace_id,purchase_return_id)
  references global.purchase_returns(workspace_id,id) on delete restrict,
 foreign key(workspace_id,supplier_id)
  references global.suppliers(workspace_id,id) on delete restrict
);
create index if not exists supplier_credit_notes_supplier_idx
 on global.supplier_credit_notes(workspace_id,supplier_id,currency_code,credit_date desc);
alter table global.supplier_credit_notes enable row level security;
drop policy if exists supplier_credit_notes_member_read on global.supplier_credit_notes;
create policy supplier_credit_notes_member_read on global.supplier_credit_notes
 for select to authenticated using(global.is_workspace_member(workspace_id));
revoke insert,update,delete on global.supplier_credit_notes from anon,authenticated;
grant select on global.supplier_credit_notes to authenticated;
grant all on global.supplier_credit_notes to service_role;

alter table global.purchase_returns
 add column if not exists supplier_credit_note_id uuid;
alter table global.purchase_returns
 drop constraint if exists purchase_returns_supplier_credit_note_fkey;
alter table global.purchase_returns
 add constraint purchase_returns_supplier_credit_note_fkey
 foreign key(workspace_id,supplier_credit_note_id)
 references global.supplier_credit_notes(workspace_id,id) on delete restrict;

create or replace function public.global_part4_create_purchase_return(
 p_user_id uuid,p_workspace_id uuid,p_values jsonb
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,global,public
as $function$
declare
 v_role text;v_key uuid;v_receipt global.purchase_receipts%rowtype;
 v_existing global.purchase_returns%rowtype;v_return global.purchase_returns%rowtype;
 v_item jsonb;v_receipt_item global.purchase_receipt_items%rowtype;
 v_qty numeric(18,4);v_previously_returned numeric(18,4);
 v_stock numeric(18,4);v_batch global.inventory_batches%rowtype;
 v_total numeric(20,0):=0;v_fingerprint text;v_number text;
 v_supplier text;v_reason text;v_date date;v_currency text;v_po_supplier text;
 v_supplier_id uuid;v_credit_id uuid;v_credit_number text;
begin
 if p_user_id is null or p_workspace_id is null or jsonb_typeof(p_values) is distinct from 'object'
  or jsonb_typeof(p_values->'items') is distinct from 'array'
  or jsonb_array_length(p_values->'items') not between 1 and 200 then
  return jsonb_build_object('ok',false,'reason','invalid_purchase_return');
 end if;
 begin
  v_key:=(p_values->>'idempotency_key')::uuid;
  v_date:=coalesce(nullif(p_values->>'return_date','')::date,current_date);
 exception when others then
  return jsonb_build_object('ok',false,'reason','invalid_purchase_return');
 end;
 v_supplier:=btrim(coalesce(p_values->>'supplier_name',''));
 v_reason:=btrim(coalesce(p_values->>'reason',''));
 if v_key is null or length(v_supplier) not between 1 and 200 or length(v_reason) not between 1 and 1000 then
  return jsonb_build_object('ok',false,'reason','invalid_purchase_return');
 end if;
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':purchase_return:'||v_key::text,0));
  v_fingerprint:=md5((p_values-'idempotency_key')::text);
  select * into v_existing from global.purchase_returns where workspace_id=p_workspace_id and idempotency_key=v_key;
  if found then
   if v_existing.created_by<>p_user_id or v_existing.request_fingerprint<>v_fingerprint then
    return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   select credit_note_number into v_credit_number from global.supplier_credit_notes
    where workspace_id=p_workspace_id and purchase_return_id=v_existing.id;
   return jsonb_build_object('ok',true,'duplicate',true,'purchase_return_id',v_existing.id,
    'return_number',v_existing.return_number,'total_minor',v_existing.total_minor,
    'supplier_credit_note_number',v_credit_number);
  end if;
  select * into v_receipt from global.purchase_receipts
   where workspace_id=p_workspace_id and id=(p_values->>'receipt_id')::uuid for update;
  if not found then return jsonb_build_object('ok',false,'reason','receipt_not_found'); end if;
  select currency_code,supplier_name into v_currency,v_po_supplier from global.purchase_orders
   where workspace_id=p_workspace_id and id=v_receipt.purchase_order_id;
  if not found or v_currency is null then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;
  if lower(btrim(coalesce(v_po_supplier,'')))<>lower(v_supplier) then
   return jsonb_build_object('ok',false,'reason','supplier_mismatch');
  end if;
  select id into v_supplier_id from global.suppliers
   where workspace_id=p_workspace_id and lower(btrim(name))=lower(v_supplier)
   order by created_at limit 1;

  v_number:='PR-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(gen_random_uuid()::text,1,8));
  insert into global.purchase_returns(workspace_id,receipt_id,warehouse_id,return_number,return_date,
   supplier_name,reason,currency_code,idempotency_key,request_fingerprint,created_by)
  values(p_workspace_id,v_receipt.id,v_receipt.warehouse_id,v_number,v_date,v_supplier,v_reason,
   v_currency,v_key,v_fingerprint,p_user_id) returning * into v_return;

  for v_item in select value from jsonb_array_elements(p_values->'items') loop
   begin v_qty:=(v_item->>'quantity')::numeric;
   exception when others then raise exception 'invalid_purchase_return_item'; end;
   if v_qty is null or v_qty<=0 or v_qty<>round(v_qty,4) then raise exception 'invalid_purchase_return_item'; end if;
   select * into v_receipt_item from global.purchase_receipt_items
    where workspace_id=p_workspace_id and receipt_id=v_receipt.id
     and id=(v_item->>'receipt_item_id')::uuid for update;
   if not found then raise exception 'receipt_item_not_found'; end if;
   select coalesce(sum(ri.quantity),0) into v_previously_returned
    from global.purchase_return_items ri join global.purchase_returns r
     on r.workspace_id=ri.workspace_id and r.id=ri.purchase_return_id
    where ri.workspace_id=p_workspace_id and ri.receipt_item_id=v_receipt_item.id and r.status='issued';
   if v_previously_returned+v_qty>v_receipt_item.quantity then raise exception 'return_quantity_exceeded'; end if;
   select quantity into v_stock from global.warehouse_stock_levels
    where workspace_id=p_workspace_id and warehouse_id=v_receipt.warehouse_id
     and product_id=v_receipt_item.product_id for update;
   if coalesce(v_stock,0)<v_qty then raise exception 'insufficient_stock'; end if;
   update global.warehouse_stock_levels set quantity=quantity-v_qty,updated_at=now()
    where workspace_id=p_workspace_id and warehouse_id=v_receipt.warehouse_id and product_id=v_receipt_item.product_id;
   select quantity into v_stock from global.stock_levels where workspace_id=p_workspace_id and product_id=v_receipt_item.product_id for update;
   if coalesce(v_stock,0)<v_qty then raise exception 'insufficient_stock'; end if;
   update global.stock_levels set quantity=quantity-v_qty,updated_at=now()
    where workspace_id=p_workspace_id and product_id=v_receipt_item.product_id;
   if v_receipt_item.batch_number is not null then
    select * into v_batch from global.inventory_batches
     where workspace_id=p_workspace_id and warehouse_id=v_receipt.warehouse_id
      and product_id=v_receipt_item.product_id and batch_number=v_receipt_item.batch_number for update;
    if not found or v_batch.quantity<v_qty then raise exception 'insufficient_batch_stock'; end if;
    update global.inventory_batches set quantity=quantity-v_qty where id=v_batch.id;
   end if;
   insert into global.purchase_return_items(workspace_id,purchase_return_id,receipt_item_id,product_id,quantity,unit_cost_minor,line_total_minor)
   values(p_workspace_id,v_return.id,v_receipt_item.id,v_receipt_item.product_id,v_qty,
    coalesce((select poi.unit_cost_minor from global.purchase_order_items poi where poi.workspace_id=p_workspace_id and poi.id=v_receipt_item.purchase_order_item_id),0),
    round(v_qty*coalesce((select poi.unit_cost_minor from global.purchase_order_items poi where poi.workspace_id=p_workspace_id and poi.id=v_receipt_item.purchase_order_item_id),0)));
   v_total:=v_total+round(v_qty*coalesce((select poi.unit_cost_minor from global.purchase_order_items poi where poi.workspace_id=p_workspace_id and poi.id=v_receipt_item.purchase_order_item_id),0));
   if v_total>9223372036854775807 then raise exception 'invalid_purchase_return_item'; end if;
   insert into global.warehouse_stock_movements(workspace_id,warehouse_id,product_id,movement_type,quantity_delta,reference_type,reference_id,idempotency_key,notes,created_by)
   values(p_workspace_id,v_receipt.warehouse_id,v_receipt_item.product_id,'purchase_return',-v_qty,'purchase_return',v_return.id,gen_random_uuid(),'Supplier return '||v_number,p_user_id);
  end loop;

  update global.purchase_returns set total_minor=v_total where workspace_id=p_workspace_id and id=v_return.id;
  if v_total>0 then
   v_credit_number:='SCN-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(gen_random_uuid()::text,1,8));
   insert into global.supplier_credit_notes(workspace_id,purchase_return_id,supplier_id,supplier_name,
    credit_note_number,credit_date,currency_code,amount_minor,created_by)
   values(p_workspace_id,v_return.id,v_supplier_id,v_supplier,v_credit_number,v_date,v_currency,v_total,p_user_id)
   returning id into v_credit_id;
   update global.purchase_returns set supplier_credit_note_id=v_credit_id where workspace_id=p_workspace_id and id=v_return.id;
  end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id::text,p_user_id,'inventory.purchase_return_created','purchase_return',v_return.id::text,
   jsonb_build_object('receipt_id',v_receipt.id,'return_number',v_number,'total_minor',v_total,'currency_code',v_currency,
    'supplier_credit_note_number',v_credit_number));
  return jsonb_build_object('ok',true,'duplicate',false,'purchase_return_id',v_return.id,
   'return_number',v_number,'total_minor',v_total,'currency_code',v_currency,
   'supplier_credit_note_number',v_credit_number);
 exception when others then
  if sqlerrm='invalid_purchase_return_item' then return jsonb_build_object('ok',false,'reason','invalid_purchase_return_item'); end if;
  if sqlerrm='receipt_item_not_found' then return jsonb_build_object('ok',false,'reason','receipt_item_not_found'); end if;
  if sqlerrm='return_quantity_exceeded' then return jsonb_build_object('ok',false,'reason','return_quantity_exceeded'); end if;
  if sqlerrm='insufficient_stock' then return jsonb_build_object('ok',false,'reason','insufficient_stock'); end if;
  if sqlerrm='insufficient_batch_stock' then return jsonb_build_object('ok',false,'reason','insufficient_batch_stock'); end if;
  raise;
 end;
end;$function$;

revoke all on function public.global_part4_create_purchase_return(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.global_part4_create_purchase_return(uuid,uuid,jsonb) to service_role;
commit;
