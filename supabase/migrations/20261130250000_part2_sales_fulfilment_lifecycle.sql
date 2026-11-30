-- Part 2: Main Workspace order-to-delivery fulfilment with reservation-only allocation.
begin;

create table if not exists public.sales_fulfilments (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  source_document_type text not null check(source_document_type in ('sales_order','delivery_order','manual_order')),
  source_document_id text not null,
  status text not null default 'reserved' check(status in (
    'reserved','backordered','picking','packed','partially_dispatched','dispatched',
    'partially_delivered','delivered','closed','cancelled'
  )),
  idempotency_key uuid not null,
  request_fingerprint text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  closed_at timestamptz,
  proof_of_delivery jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,id),
  unique(workspace_id,idempotency_key)
);
create table if not exists public.sales_fulfilment_lines (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  fulfilment_id uuid not null,
  stock_id uuid not null references public.stock(id) on delete restrict,
  ordered_quantity numeric(20,6) not null check(ordered_quantity>0),
  reserved_quantity numeric(20,6) not null default 0 check(reserved_quantity>=0),
  backorder_quantity numeric(20,6) not null default 0 check(backorder_quantity>=0),
  dispatched_quantity numeric(20,6) not null default 0 check(dispatched_quantity>=0),
  delivered_quantity numeric(20,6) not null default 0 check(delivered_quantity>=0),
  reservation_id uuid references public.inventory_stock_reservations(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,fulfilment_id,stock_id),
  foreign key(workspace_id,fulfilment_id)
    references public.sales_fulfilments(workspace_id,id) on delete cascade,
  check(reserved_quantity+backorder_quantity=ordered_quantity),
  check(dispatched_quantity<=reserved_quantity),
  check(delivered_quantity<=dispatched_quantity)
);
create index if not exists sales_fulfilments_source_idx
  on public.sales_fulfilments(workspace_id,source_document_type,source_document_id);
create index if not exists sales_fulfilment_lines_header_idx
  on public.sales_fulfilment_lines(workspace_id,fulfilment_id);
alter table public.sales_fulfilments enable row level security;
alter table public.sales_fulfilment_lines enable row level security;
revoke all on public.sales_fulfilments,public.sales_fulfilment_lines from public,anon,authenticated;
grant all on public.sales_fulfilments,public.sales_fulfilment_lines to service_role;
drop policy if exists sales_fulfilments_deny_client on public.sales_fulfilments;
create policy sales_fulfilments_deny_client on public.sales_fulfilments
for all to anon,authenticated using(false) with check(false);
drop policy if exists sales_fulfilment_lines_deny_client on public.sales_fulfilment_lines;
create policy sales_fulfilment_lines_deny_client on public.sales_fulfilment_lines
for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_create_fulfilment(
 p_workspace_id text,p_warehouse_id uuid,p_source_document_type text,p_source_document_id text,
 p_lines jsonb,p_idempotency_key uuid,p_notes text default null
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_fingerprint text;v_existing public.sales_fulfilments%rowtype;
 v_fulfilment_id uuid;v_line jsonb;v_stock_id uuid;v_ordered numeric(20,6);
 v_stock public.stock%rowtype;v_reserved numeric(20,6);v_available numeric(20,6);
 v_reserve numeric(20,6);v_reservation_result jsonb;v_reservation_id uuid;
 v_any_backorder boolean:=false;v_line_count integer:=0;
begin
 if v_user is null or not public.has_ws_role(
   p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]
 ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_warehouse_id is null or p_source_document_type is null or p_source_document_type not in ('sales_order','delivery_order','manual_order')
   or p_lines is null or jsonb_typeof(p_lines) is distinct from 'array'
   or nullif(btrim(p_source_document_id),'') is null or p_idempotency_key is null
   or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 or jsonb_array_length(p_lines)>300 then
   return jsonb_build_object('ok',false,'reason','invalid_fulfilment_request');
 end if;
 if not exists(select 1 from public.warehouses where workspace_id=p_workspace_id and id=p_warehouse_id and is_active) then
   return jsonb_build_object('ok',false,'reason','warehouse_not_found');
 end if;
 if (select count(*) from jsonb_array_elements(p_lines))
    <> (select count(distinct value->>'stock_id') from jsonb_array_elements(p_lines)) then
   return jsonb_build_object('ok',false,'reason','duplicate_fulfilment_stock_lines');
 end if;
 v_fingerprint:=md5(jsonb_build_object('warehouse',p_warehouse_id,'source_type',p_source_document_type,
   'source_id',p_source_document_id,'lines',p_lines)::text);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
 select * into v_existing from public.sales_fulfilments
 where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
 if found then
   if v_existing.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
   return jsonb_build_object('ok',true,'duplicate',true,'fulfilment_id',v_existing.id,'status',v_existing.status);
 end if;
 insert into public.sales_fulfilments(
   workspace_id,warehouse_id,source_document_type,source_document_id,status,
   idempotency_key,request_fingerprint,created_by,notes
 ) values(
   p_workspace_id,p_warehouse_id,p_source_document_type,btrim(p_source_document_id),'reserved',
   p_idempotency_key,v_fingerprint,v_user,left(coalesce(p_notes,''),1000)
 ) returning id into v_fulfilment_id;

 for v_line in select value from jsonb_array_elements(p_lines) loop
   if coalesce(v_line->>'stock_id','') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_line->>'quantity','') !~ '^\d+(\.\d{1,6})?$' then
     raise exception using errcode='22023',message='invalid_fulfilment_line';
   end if;
   v_stock_id:=(v_line->>'stock_id')::uuid;v_ordered:=(v_line->>'quantity')::numeric;
   if v_ordered<=0 then raise exception using errcode='22023',message='invalid_fulfilment_quantity'; end if;
   select * into v_stock from public.stock
   where workspace_id=p_workspace_id and warehouse_id=p_warehouse_id and id=v_stock_id for update;
   if not found then raise exception using errcode='23503',message='fulfilment_stock_item_not_found'; end if;
   select coalesce(sum(quantity-fulfilled_quantity),0) into v_reserved
   from public.inventory_stock_reservations
   where workspace_id=p_workspace_id and stock_id=v_stock_id and status='reserved'
     and (expires_at is null or expires_at>now());
   v_available:=greatest(v_stock.quantity-v_reserved,0);
   v_reserve:=least(v_ordered,v_available);
   v_reservation_id:=null;
   if v_reserve>0 then
     v_reservation_result:=public.main_workspace_reserve_stock(
       p_workspace_id,v_stock_id,v_reserve,'sales_fulfilment',v_fulfilment_id::text,
       md5(p_idempotency_key::text||':'||v_stock_id::text)::uuid
     );
     if coalesce((v_reservation_result->>'ok')::boolean,false)=false then
       raise exception using errcode='23514',message='fulfilment_reservation_failed',
         detail=coalesce(v_reservation_result->>'reason','unknown');
     end if;
     v_reservation_id:=(v_reservation_result->>'reservation_id')::uuid;
   end if;
   insert into public.sales_fulfilment_lines(
     workspace_id,fulfilment_id,stock_id,ordered_quantity,reserved_quantity,
     backorder_quantity,reservation_id
   ) values(
     p_workspace_id,v_fulfilment_id,v_stock_id,v_ordered,v_reserve,
     v_ordered-v_reserve,v_reservation_id
   );
   if v_reserve<v_ordered then v_any_backorder:=true; end if;
   v_line_count:=v_line_count+1;
 end loop;
 if v_any_backorder then
   update public.sales_fulfilments set status='backordered' where workspace_id=p_workspace_id and id=v_fulfilment_id;
 end if;
 return jsonb_build_object('ok',true,'duplicate',false,'fulfilment_id',v_fulfilment_id,
   'status',case when v_any_backorder then 'backordered' else 'reserved' end,'line_count',v_line_count);
end;
$function$;

create or replace function public.main_workspace_set_fulfilment_stage(
 p_workspace_id text,p_fulfilment_id uuid,p_next_stage text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_row public.sales_fulfilments%rowtype;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_next_stage is null or p_next_stage not in ('picking','packed') then return jsonb_build_object('ok',false,'reason','invalid_fulfilment_stage'); end if;
 select * into v_row from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','fulfilment_not_found'); end if;
 if p_next_stage='picking' and v_row.status not in ('reserved','backordered','partially_dispatched') then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_ready_for_picking');
 end if;
 if p_next_stage='packed' and v_row.status<>'picking' then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_picking');
 end if;
 if p_next_stage='picking' and not exists(
   select 1 from public.sales_fulfilment_lines where workspace_id=p_workspace_id
     and fulfilment_id=p_fulfilment_id and reserved_quantity>dispatched_quantity
 ) then return jsonb_build_object('ok',false,'reason','no_reserved_stock_to_pick'); end if;
 update public.sales_fulfilments set status=p_next_stage,updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 return jsonb_build_object('ok',true,'status',p_next_stage);
end;
$function$;

create or replace function public.main_workspace_dispatch_fulfilment(
 p_workspace_id text,p_fulfilment_id uuid,p_items jsonb,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_header public.sales_fulfilments%rowtype;
 v_item jsonb;v_line public.sales_fulfilment_lines%rowtype;v_qty numeric(20,6);
 v_result jsonb;v_key uuid;v_all_dispatched boolean;v_count integer:=0;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_idempotency_key is null or p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then
   return jsonb_build_object('ok',false,'reason','invalid_dispatch_request');
 end if;
 select * into v_header from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found or v_header.status not in ('packed','partially_dispatched') then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_dispatchable');
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
   if coalesce(v_item->>'line_id','') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_item->>'quantity','') !~ '^\d+(\.\d{1,6})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_dispatch_line');
   end if;
   select * into v_line from public.sales_fulfilment_lines
   where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
     and id=(v_item->>'line_id')::uuid for update;
   v_qty:=(v_item->>'quantity')::numeric;
   if not found or v_line.reservation_id is null or v_qty<=0
      or v_qty>v_line.reserved_quantity-v_line.dispatched_quantity then
     return jsonb_build_object('ok',false,'reason','dispatch_exceeds_reserved_quantity');
   end if;
 end loop;
 for v_item in select value from jsonb_array_elements(p_items) loop
   select * into v_line from public.sales_fulfilment_lines
   where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
     and id=(v_item->>'line_id')::uuid for update;
   v_qty:=(v_item->>'quantity')::numeric;
   v_key:=md5(p_idempotency_key::text||':'||v_line.id::text)::uuid;
   v_result:=public.main_workspace_fulfill_stock_reservation(
     p_workspace_id,v_line.reservation_id,v_qty,
     'Sales order dispatch '||v_header.source_document_id,v_key
   );
   if coalesce((v_result->>'ok')::boolean,false)=false then
     raise exception using errcode='23514',message='fulfilment_stock_dispatch_failed',
       detail=coalesce(v_result->>'reason','unknown');
   end if;
   update public.sales_fulfilment_lines
   set dispatched_quantity=dispatched_quantity+v_qty,updated_at=now()
   where workspace_id=p_workspace_id and id=v_line.id;
   v_count:=v_count+1;
 end loop;
 select bool_and(dispatched_quantity>=ordered_quantity) into v_all_dispatched
 from public.sales_fulfilment_lines where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id;
 update public.sales_fulfilments
 set status=case when coalesce(v_all_dispatched,false) then 'dispatched' else 'partially_dispatched' end,
     dispatched_at=coalesce(dispatched_at,now()),updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 return jsonb_build_object('ok',true,'status',case when coalesce(v_all_dispatched,false) then 'dispatched' else 'partially_dispatched' end,'dispatched_lines',v_count);
end;
$function$;

create or replace function public.main_workspace_record_fulfilment_delivery(
 p_workspace_id text,p_fulfilment_id uuid,p_items jsonb,p_pod jsonb
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_header public.sales_fulfilments%rowtype;
 v_item jsonb;v_line public.sales_fulfilment_lines%rowtype;v_qty numeric(20,6);
 v_all_delivered boolean;v_count integer:=0;v_proof jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0
    or p_pod is null or jsonb_typeof(p_pod) is distinct from 'object'
    or length(btrim(coalesce(p_pod->>'reference','')))<2
    or length(btrim(coalesce(p_pod->>'received_by','')))<2 then
   return jsonb_build_object('ok',false,'reason','proof_of_delivery_required');
 end if;
 select * into v_header from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found or v_header.status not in ('dispatched','partially_dispatched','partially_delivered') then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_deliverable');
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
   if coalesce(v_item->>'line_id','') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_item->>'quantity','') !~ '^\d+(\.\d{1,6})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_delivery_line');
   end if;
   select * into v_line from public.sales_fulfilment_lines
   where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
     and id=(v_item->>'line_id')::uuid for update;
   v_qty:=(v_item->>'quantity')::numeric;
   if not found or v_qty<=0 or v_qty>v_line.dispatched_quantity-v_line.delivered_quantity then
     return jsonb_build_object('ok',false,'reason','delivery_exceeds_dispatched_quantity');
   end if;
 end loop;
 for v_item in select value from jsonb_array_elements(p_items) loop
   update public.sales_fulfilment_lines
   set delivered_quantity=delivered_quantity+(v_item->>'quantity')::numeric,updated_at=now()
   where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
     and id=(v_item->>'line_id')::uuid;
   v_count:=v_count+1;
 end loop;
 select bool_and(delivered_quantity>=ordered_quantity) into v_all_delivered
 from public.sales_fulfilment_lines where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id;
 v_proof:=p_pod||jsonb_build_object('recorded_by',v_user,'recorded_at',now());
 update public.sales_fulfilments
 set status=case when coalesce(v_all_delivered,false) then 'delivered' else 'partially_delivered' end,
     delivered_at=case when coalesce(v_all_delivered,false) then now() else delivered_at end,
     proof_of_delivery=proof_of_delivery||jsonb_build_array(v_proof),updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 return jsonb_build_object('ok',true,'status',case when coalesce(v_all_delivered,false) then 'delivered' else 'partially_delivered' end,'delivered_lines',v_count);
end;
$function$;

create or replace function public.main_workspace_close_fulfilment(
 p_workspace_id text,p_fulfilment_id uuid,p_reason text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_header public.sales_fulfilments%rowtype;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if length(btrim(coalesce(p_reason,'')))<5 or length(p_reason)>500 then
   return jsonb_build_object('ok',false,'reason','closure_reason_required');
 end if;
 select * into v_header from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','fulfilment_not_found'); end if;
 if v_header.status='closed' then return jsonb_build_object('ok',true,'status','closed','duplicate',true); end if;
 if v_header.status<>'delivered' then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_fully_delivered');
 end if;
 if exists(select 1 from public.sales_fulfilment_lines
   where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
     and (delivered_quantity<>ordered_quantity or backorder_quantity<>0)) then
   return jsonb_build_object('ok',false,'reason','fulfilment_has_open_quantities');
 end if;
 update public.sales_fulfilments set status='closed',closed_at=now(),
   notes=left(coalesce(notes,'')||E'\nClosed: '||btrim(p_reason),1500),updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 return jsonb_build_object('ok',true,'status','closed');
end;
$function$;

alter table public.invoices
  add column if not exists fulfilment_id uuid;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='invoices_fulfilment_fk') then
    alter table public.invoices add constraint invoices_fulfilment_fk
      foreign key(workspace_id,fulfilment_id)
      references public.sales_fulfilments(workspace_id,id) on delete restrict;
  end if;
end
$constraints$;

create or replace function public.main_workspace_link_invoice_to_fulfilment(
 p_workspace_id text,p_invoice_id uuid,p_fulfilment_id uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_invoice public.invoices%rowtype;v_header public.sales_fulfilments%rowtype;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select * into v_invoice from public.invoices
 where workspace_id=p_workspace_id and id=p_invoice_id for update;
 if not found or not v_invoice.is_draft or v_invoice.stock_applied then
   return jsonb_build_object('ok',false,'reason','invoice_must_be_unissued_draft');
 end if;
 if v_invoice.fulfilment_id is not null then
   if v_invoice.fulfilment_id=p_fulfilment_id then return jsonb_build_object('ok',true,'duplicate',true,'invoice_id',p_invoice_id,'fulfilment_id',p_fulfilment_id); end if;
   return jsonb_build_object('ok',false,'reason','invoice_already_linked_to_fulfilment');
 end if;
 select * into v_header from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found or v_header.status not in ('delivered','closed') then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_delivered');
 end if;
 if exists(
   with invoice_qty as (
     select lower(trim(ii.description)) product_name,sum(ii.quantity)::numeric(20,6) qty
     from public.invoice_items ii where ii.invoice_id=p_invoice_id group by lower(trim(ii.description))
   ), fulfil_qty as (
     select lower(trim(s.name)) product_name,sum(fl.dispatched_quantity)::numeric(20,6) qty
     from public.sales_fulfilment_lines fl join public.stock s on s.id=fl.stock_id
     where fl.workspace_id=p_workspace_id and fl.fulfilment_id=p_fulfilment_id
     group by lower(trim(s.name))
   )
   select 1 from invoice_qty i
   where exists(select 1 from public.stock s where s.workspace_id=p_workspace_id and lower(trim(s.name))=i.product_name)
     and coalesce((select f.qty from fulfil_qty f where f.product_name=i.product_name),0)<>i.qty
 ) then return jsonb_build_object('ok',false,'reason','invoice_quantities_do_not_match_fulfilment'); end if;
 update public.invoices set fulfilment_id=p_fulfilment_id
 where workspace_id=p_workspace_id and id=p_invoice_id;
 return jsonb_build_object('ok',true,'invoice_id',p_invoice_id,'fulfilment_id',p_fulfilment_id);
end;
$function$;

create or replace function public.guard_main_workspace_invoice_fulfilment_stock()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_status text;v_open integer;
begin
 if new.is_draft is distinct from false or new.fulfilment_id is null then return new; end if;
 select status into v_status from public.sales_fulfilments
 where workspace_id=new.workspace_id and id=new.fulfilment_id;
 if v_status not in ('delivered','closed') then
   raise exception using errcode='23514',message='linked_fulfilment_must_be_delivered_before_invoice_issue';
 end if;
 select count(*) into v_open from public.sales_fulfilment_lines
 where workspace_id=new.workspace_id and fulfilment_id=new.fulfilment_id
   and (delivered_quantity<>ordered_quantity or backorder_quantity<>0);
 if v_open>0 then raise exception using errcode='23514',message='linked_fulfilment_has_open_quantities'; end if;
 if exists(
   with invoice_qty as (
     select lower(trim(ii.description)) product_name,sum(ii.quantity)::numeric(20,6) qty
     from public.invoice_items ii where ii.invoice_id=new.id group by lower(trim(ii.description))
   ), fulfil_qty as (
     select lower(trim(s.name)) product_name,sum(fl.dispatched_quantity)::numeric(20,6) qty
     from public.sales_fulfilment_lines fl join public.stock s on s.id=fl.stock_id
     where fl.workspace_id=new.workspace_id and fl.fulfilment_id=new.fulfilment_id
     group by lower(trim(s.name))
   )
   select 1 from invoice_qty i
   where exists(select 1 from public.stock s where s.workspace_id=new.workspace_id and lower(trim(s.name))=i.product_name)
     and coalesce((select f.qty from fulfil_qty f where f.product_name=i.product_name),0)<>i.qty
   union all
   select 1 from fulfil_qty f
   where coalesce((select i.qty from invoice_qty i where i.product_name=f.product_name),0)<>f.qty
 ) then
   raise exception using errcode='23514',message='invoice_quantities_do_not_match_fulfilment';
 end if;
 new.stock_applied:=true;
 return new;
end;
$function$;
revoke all on function public.guard_main_workspace_invoice_fulfilment_stock() from public,anon,authenticated;
drop trigger if exists main_workspace_invoice_fulfilment_stock_guard on public.invoices;
create trigger main_workspace_invoice_fulfilment_stock_guard
before insert or update of is_draft,fulfilment_id on public.invoices
for each row execute function public.guard_main_workspace_invoice_fulfilment_stock();

revoke all on function public.main_workspace_create_fulfilment(text,uuid,text,text,jsonb,uuid,text) from public,anon;
revoke all on function public.main_workspace_set_fulfilment_stage(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_dispatch_fulfilment(text,uuid,jsonb,uuid) from public,anon;
revoke all on function public.main_workspace_record_fulfilment_delivery(text,uuid,jsonb,jsonb) from public,anon;
revoke all on function public.main_workspace_close_fulfilment(text,uuid,text) from public,anon;
revoke all on function public.main_workspace_link_invoice_to_fulfilment(text,uuid,uuid) from public,anon;
grant execute on function public.main_workspace_create_fulfilment(text,uuid,text,text,jsonb,uuid,text) to authenticated;
grant execute on function public.main_workspace_set_fulfilment_stage(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_dispatch_fulfilment(text,uuid,jsonb,uuid) to authenticated;
grant execute on function public.main_workspace_record_fulfilment_delivery(text,uuid,jsonb,jsonb) to authenticated;
grant execute on function public.main_workspace_close_fulfilment(text,uuid,text) to authenticated;
grant execute on function public.main_workspace_link_invoice_to_fulfilment(text,uuid,uuid) to authenticated;

commit;
