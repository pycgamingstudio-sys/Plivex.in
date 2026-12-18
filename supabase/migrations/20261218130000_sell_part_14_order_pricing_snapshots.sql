-- Part 14: persist the server-resolved commercial price on every sales-order line.
-- This migration never changes tax inputs or Tax Engine behaviour.
begin;

alter table public.sales_order_items
  add column if not exists price_list_id uuid,
  add column if not exists commercial_price_snapshot jsonb not null default '{}'::jsonb;
alter table public.sales_order_items
  add constraint sales_order_items_price_list_fk
  foreign key (workspace_id,price_list_id)
  references public.sales_price_lists(workspace_id,id) on delete restrict;
create index if not exists sales_order_items_price_list_idx
  on public.sales_order_items(workspace_id,price_list_id)
  where price_list_id is not null;

alter table public.sales_orders
  add column if not exists pricing_approval_status text not null default 'not_required'
  check (pricing_approval_status in ('not_required','pending','approved'));

create or replace function public.main_workspace_guard_sales_price_snapshot()
returns trigger language plpgsql
set search_path=pg_catalog,public
as $function$
begin
  if old.commercial_price_snapshot <> '{}'::jsonb
     and (new.commercial_price_snapshot is distinct from old.commercial_price_snapshot
       or new.price_list_id is distinct from old.price_list_id) then
    raise exception using errcode='55000',message='sales_price_snapshot_immutable';
  end if;
  return new;
end;
$function$;
drop trigger if exists sales_order_items_price_snapshot_immutable on public.sales_order_items;
create trigger sales_order_items_price_snapshot_immutable
before update of commercial_price_snapshot,price_list_id on public.sales_order_items
for each row execute function public.main_workspace_guard_sales_price_snapshot();

alter function public.main_workspace_create_sales_order(text,uuid,text,jsonb,date,text,uuid)
  rename to main_workspace_create_sales_order_unpriced;

create function public.main_workspace_create_sales_order(
 p_workspace_id text,p_client_id uuid,p_client_name text,p_items jsonb,
 p_expected_date date default null,p_notes text default null,p_idempotency_key uuid default null
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_item jsonb;v_items jsonb:='[]'::jsonb;
 v_pricing jsonb;v_snapshot jsonb;v_result jsonb;v_order_id uuid;
 v_stock_id uuid;v_quantity numeric;v_unit_price numeric;v_currency text;
 v_existing public.sales_orders%rowtype;v_request_fingerprint text;v_approval_status text;
 v_requires_approval boolean:=false;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_idempotency_key is null then return jsonb_build_object('ok',false,'reason','invalid_order'); end if;
 v_request_fingerprint:=encode(pg_catalog.sha256(convert_to(jsonb_build_object(
   'client_id',p_client_id,'client_name',btrim(p_client_name),'items',p_items,
   'expected_date',p_expected_date,'notes',nullif(btrim(p_notes),''))::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
 select * into v_existing from public.sales_orders
 where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key for update;
 if found then
   if v_existing.request_fingerprint is distinct from v_request_fingerprint then
     return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   return jsonb_build_object('ok',true,'sales_order_id',v_existing.id,'duplicate',true,
     'pricing_approval_required',v_existing.pricing_approval_status='pending',
     'pricing_approval_status',v_existing.pricing_approval_status);
 end if;
 if jsonb_typeof(p_items) is distinct from 'array' then
   return public.main_workspace_create_sales_order_unpriced(
     p_workspace_id,p_client_id,p_client_name,p_items,p_expected_date,p_notes,p_idempotency_key);
 end if;
 select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;
 if v_currency is null then return jsonb_build_object('ok',false,'reason','workspace_currency_not_ready'); end if;

 for v_item in select value from jsonb_array_elements(p_items) loop
   v_snapshot:=null;
   if coalesce(v_item->>'stock_id','') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      and coalesce(v_item->>'quantity','') ~ '^[0-9]{1,14}([.][0-9]{1,4})?$' then
     v_stock_id:=(v_item->>'stock_id')::uuid;
     v_quantity:=(v_item->>'quantity')::numeric;
     v_pricing:=public.main_workspace_resolve_sales_price(p_workspace_id,p_client_id,v_stock_id,v_quantity,current_date);
     if coalesce((v_pricing->>'ok')::boolean,false) then
       v_unit_price:=(v_pricing->>'unit_price')::numeric;
       v_item:=jsonb_set(v_item,'{unit_price}',to_jsonb(v_unit_price),true);
       v_snapshot:=jsonb_build_object(
         'source','price_list','price_list_id',v_pricing->>'price_list_id',
         'price_list_name',v_pricing->>'price_list_name','currency_code',v_currency,
         'quantity',v_quantity,'base_unit_price',v_pricing->'base_unit_price',
         'unit_price',v_unit_price,'discount_type',v_pricing->'discount_type',
         'discount_value',v_pricing->'discount_value','discount_amount',v_pricing->'discount_amount',
         'margin_amount',v_pricing->'margin_amount','margin_percent',v_pricing->'margin_percent',
         'requires_approval',coalesce((v_pricing->>'requires_approval')::boolean,false),
         'resolved_at',transaction_timestamp()
       );
       v_requires_approval:=v_requires_approval or coalesce((v_pricing->>'requires_approval')::boolean,false);
     elsif v_pricing->>'reason'='price_not_found' then
       v_snapshot:=jsonb_build_object('source','manual','currency_code',v_currency,
         'quantity',v_quantity,'unit_price',v_item->'unit_price','resolved_at',transaction_timestamp());
     else
       return v_pricing;
     end if;
   else
     v_snapshot:=jsonb_build_object('source','manual','currency_code',v_currency,
       'unit_price',v_item->'unit_price','resolved_at',transaction_timestamp());
   end if;
   v_item:=jsonb_set(v_item,'{commercial_price_snapshot}',coalesce(v_snapshot,'{}'::jsonb),true);
   v_items:=v_items||jsonb_build_array(v_item);
 end loop;

 v_result:=public.main_workspace_create_sales_order_unpriced(
   p_workspace_id,p_client_id,p_client_name,v_items,p_expected_date,p_notes,p_idempotency_key);
 if coalesce((v_result->>'ok')::boolean,false) is not true then return v_result; end if;
 v_order_id:=nullif(v_result->>'sales_order_id','')::uuid;
 if v_order_id is null then return jsonb_build_object('ok',false,'reason','sales_order_save_failed'); end if;

 update public.sales_order_items soi
 set price_list_id=nullif(x.value->'commercial_price_snapshot'->>'price_list_id','')::uuid,
     commercial_price_snapshot=x.value->'commercial_price_snapshot'
 from jsonb_array_elements(v_items) x(value)
 where soi.workspace_id=p_workspace_id and soi.sales_order_id=v_order_id
   and soi.stock_id is not distinct from nullif(x.value->>'stock_id','')::uuid
   and soi.quantity=(x.value->>'quantity')::numeric
   and soi.description=x.value->>'description';
 update public.sales_orders set request_fingerprint=v_request_fingerprint,
   pricing_approval_status=case when v_requires_approval then 'pending' else 'not_required' end,
   updated_at=now() where workspace_id=p_workspace_id and id=v_order_id
   returning pricing_approval_status into v_approval_status;
 if v_requires_approval then
   insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload,occurred_at)
   values(p_workspace_id,'sales.price_approval_required','sales_order',v_order_id::text,
     'sales-price-approval:'||v_order_id::text,
     jsonb_build_object('status','pending','client_name',p_client_name,'sales_order_id',v_order_id),
     transaction_timestamp())
   on conflict(dedupe_key) do nothing;
 end if;
 return v_result||jsonb_build_object('pricing_approval_required',v_requires_approval,
   'pricing_approval_status',case when v_requires_approval then 'pending' else 'not_required' end);
end;
$function$;

alter function public.main_workspace_set_sales_document_status(text,text,uuid,text)
  rename to main_workspace_set_sales_document_status_unpriced;

create function public.main_workspace_set_sales_document_status(
 p_workspace_id text,p_document_type text,p_document_id uuid,p_status text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_approval text;
begin
 if p_document_type='sales_order' and p_status='confirmed' then
   select pricing_approval_status into v_approval from public.sales_orders
   where workspace_id=p_workspace_id and id=p_document_id;
   if not found then return jsonb_build_object('ok',false,'reason','sales_order_not_found'); end if;
   if v_approval='pending' then return jsonb_build_object('ok',false,'reason','pricing_approval_required'); end if;
 end if;
 return public.main_workspace_set_sales_document_status_unpriced(
   p_workspace_id,p_document_type,p_document_id,p_status);
end;
$function$;

alter function public.main_workspace_list_sales_documents(text)
  rename to main_workspace_list_sales_documents_unpriced;

create function public.main_workspace_list_sales_documents(p_workspace_id text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_result jsonb;v_order jsonb;v_orders jsonb:='[]'::jsonb;
 v_items jsonb;v_order_id uuid;v_approval text;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 v_result:=public.main_workspace_list_sales_documents_unpriced(p_workspace_id);
 if coalesce((v_result->>'ok')::boolean,false) is not true then return v_result; end if;
 for v_order in select value from jsonb_array_elements(coalesce(v_result->'sales_orders','[]'::jsonb)) loop
   v_order_id:=(v_order->>'id')::uuid;
   select pricing_approval_status into v_approval from public.sales_orders
   where workspace_id=p_workspace_id and id=v_order_id;
   select coalesce(jsonb_agg(
     jsonb_set(jsonb_set(item.value,'{price_list_id}',to_jsonb(si.price_list_id),true),
       '{commercial_price_snapshot}',si.commercial_price_snapshot,true)
     order by si.id),'[]'::jsonb) into v_items
   from jsonb_array_elements(coalesce(v_order->'items','[]'::jsonb)) item(value)
   join public.sales_order_items si on si.workspace_id=p_workspace_id
     and si.sales_order_id=v_order_id and si.id=(item.value->>'id')::uuid;
   v_order:=jsonb_set(v_order,'{items}',coalesce(v_items,'[]'::jsonb),true);
   v_order:=jsonb_set(v_order,'{pricing_approval_status}',to_jsonb(coalesce(v_approval,'not_required')),true);
   v_orders:=v_orders||jsonb_build_array(v_order);
 end loop;
 return jsonb_set(v_result,'{sales_orders}',v_orders,true);
end;
$function$;

create or replace function public.main_workspace_approve_sales_pricing_exception(
 p_workspace_id text,p_sales_order_id uuid,p_reason text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_status text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if length(btrim(coalesce(p_reason,'')))<5 or length(p_reason)>500 then
   return jsonb_build_object('ok',false,'reason','approval_reason_required');
 end if;
 update public.sales_orders set pricing_approval_status='approved',updated_at=now()
 where workspace_id=p_workspace_id and id=p_sales_order_id and pricing_approval_status='pending'
 returning pricing_approval_status into v_status;
 if not found then return jsonb_build_object('ok',false,'reason','pricing_approval_not_pending'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales_order.pricing_exception_approved','sales_order',p_sales_order_id::text,
   jsonb_build_object('reason',btrim(p_reason)));
 return jsonb_build_object('ok',true,'pricing_approval_status',v_status);
end;
$function$;

revoke all on function public.main_workspace_list_sales_documents_unpriced(text) from public,anon,authenticated;
revoke all on function public.main_workspace_list_sales_documents(text) from public,anon;
revoke all on function public.main_workspace_create_sales_order_unpriced(text,uuid,text,jsonb,date,text,uuid) from public,anon,authenticated;
revoke all on function public.main_workspace_set_sales_document_status_unpriced(text,text,uuid,text) from public,anon,authenticated;
revoke all on function public.main_workspace_create_sales_order(text,uuid,text,jsonb,date,text,uuid) from public,anon;
revoke all on function public.main_workspace_set_sales_document_status(text,text,uuid,text) from public,anon;
revoke all on function public.main_workspace_approve_sales_pricing_exception(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_list_sales_documents(text) to authenticated;
grant execute on function public.main_workspace_create_sales_order(text,uuid,text,jsonb,date,text,uuid) to authenticated;
grant execute on function public.main_workspace_set_sales_document_status(text,text,uuid,text) to authenticated;
grant execute on function public.main_workspace_approve_sales_pricing_exception(text,uuid,text) to authenticated;

commit;
