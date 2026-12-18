begin;
alter table public.sales_orders
 add column if not exists source_quotation_id uuid,
 add column if not exists shipping_amount numeric(20,4) not null default 0,
 add column if not exists discount_amount numeric(20,4) not null default 0,
 add column if not exists adjustments_amount numeric(20,4) not null default 0;
create unique index if not exists sales_orders_workspace_source_quotation_uq
 on public.sales_orders(workspace_id,source_quotation_id) where source_quotation_id is not null;

create table if not exists public.sales_order_invoice_links (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null,
 sales_order_id uuid not null references public.sales_orders(id) on delete cascade,
 invoice_id uuid not null references public.invoices(id) on delete cascade,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 unique(workspace_id,sales_order_id,invoice_id)
);
create index if not exists sales_order_invoice_links_invoice_idx
 on public.sales_order_invoice_links(workspace_id,invoice_id);

-- Add note tax columns before the sales-document list RPC selects them.
alter table public.credit_debit_notes
 add column if not exists taxable_amount numeric(20,4) not null default 0,
 add column if not exists tax_amount numeric(20,4) not null default 0;
alter table public.sales_order_invoice_links enable row level security;
drop policy if exists sales_order_invoice_links_workspace_read on public.sales_order_invoice_links;
create policy sales_order_invoice_links_workspace_read on public.sales_order_invoice_links
 for select to authenticated using (
  public.has_ws_role(workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'employee'::app_role,'storekeeper'::app_role])
 );
grant select on public.sales_order_invoice_links to authenticated;

create or replace function public.main_workspace_link_sales_order_quotation(
 p_workspace_id text,p_sales_order_id uuid,p_quotation_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 v_user uuid:=auth.uid();v_order public.sales_orders%rowtype;v_quote public.quotations%rowtype;
 v_other uuid;v_tax_total numeric(20,4);v_shipping numeric(20,4);v_discount numeric(20,4);
 v_total numeric(20,4);v_adjustments numeric(20,4);
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select * into v_order from public.sales_orders where workspace_id=p_workspace_id and id=p_sales_order_id for update;
 if not found or v_order.status<>'draft' then return jsonb_build_object('ok',false,'reason','draft_sales_order_unavailable'); end if;
 select * into v_quote from public.quotations where workspace_id=p_workspace_id and id=p_quotation_id for update;
 if not found or lower(coalesce(v_quote.status,'')) in ('draft','cancelled','rejected','declined') then
  return jsonb_build_object('ok',false,'reason','quotation_not_accepted_or_available');
 end if;
 if v_quote.currency_code is not null and upper(v_quote.currency_code)<>v_order.currency_code then
  return jsonb_build_object('ok',false,'reason','quotation_currency_mismatch');
 end if;
 if v_order.client_id is not null and v_quote.client_id is not null and v_order.client_id<>v_quote.client_id then
  return jsonb_build_object('ok',false,'reason','quotation_customer_mismatch');
 end if;
 select id into v_other from public.sales_orders where workspace_id=p_workspace_id and source_quotation_id=p_quotation_id and id<>p_sales_order_id limit 1;
 if v_other is not null then return jsonb_build_object('ok',false,'reason','quotation_already_converted','sales_order_id',v_other); end if;
 v_tax_total:=coalesce((v_quote.tax_estimate->>'taxMinor')::numeric/100,round(v_order.subtotal*coalesce(v_quote.tax_rate,0)/100,2));
 v_shipping:=coalesce((v_quote.tax_estimate->>'shippingMinor')::numeric/100,0);
 v_discount:=coalesce((v_quote.tax_estimate->>'discountMinor')::numeric/100,0);
 v_total:=coalesce((v_quote.tax_estimate->>'totalMinor')::numeric/100,v_quote.total);
 v_adjustments:=round(v_total-v_order.subtotal-v_tax_total,2);
 update public.sales_orders set source_quotation_id=p_quotation_id,
  client_id=coalesce(client_id,v_quote.client_id),client_name=coalesce(nullif(btrim(v_quote.client_name),''),client_name),
  tax_total=v_tax_total,total=v_total,shipping_amount=v_shipping,discount_amount=v_discount,
  adjustments_amount=v_adjustments,updated_at=now()
 where workspace_id=p_workspace_id and id=p_sales_order_id;
 return jsonb_build_object('ok',true,'sales_order_id',p_sales_order_id,'quotation_id',p_quotation_id,
  'tax_total',v_tax_total,'shipping_amount',v_shipping,'discount_amount',v_discount,
  'adjustments_amount',v_adjustments,'total',v_total);
end $$;
revoke all on function public.main_workspace_link_sales_order_quotation(text,uuid,uuid) from public,anon;
grant execute on function public.main_workspace_link_sales_order_quotation(text,uuid,uuid) to authenticated;

create or replace function public.main_workspace_link_sales_order_invoice(
 p_workspace_id text,p_sales_order_id uuid,p_invoice_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_user uuid:=auth.uid();v_order public.sales_orders%rowtype;v_invoice public.invoices%rowtype;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select * into v_order from public.sales_orders where workspace_id=p_workspace_id and id=p_sales_order_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','sales_order_not_found'); end if;
 select * into v_invoice from public.invoices where workspace_id=p_workspace_id and id=p_invoice_id for share;
 if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
 if v_order.client_id is not null and v_invoice.client_id is not null and v_order.client_id<>v_invoice.client_id then
  return jsonb_build_object('ok',false,'reason','invoice_customer_mismatch');
 end if;
 if upper(coalesce(v_invoice.currency,''))<>v_order.currency_code then
  return jsonb_build_object('ok',false,'reason','invoice_currency_mismatch');
 end if;
 insert into public.sales_order_invoice_links(workspace_id,sales_order_id,invoice_id,created_by)
 values(p_workspace_id,p_sales_order_id,p_invoice_id,v_user) on conflict(workspace_id,sales_order_id,invoice_id) do nothing;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales_order.invoice_linked','sales_order',p_sales_order_id::text,jsonb_build_object('invoice_id',p_invoice_id));
 return jsonb_build_object('ok',true,'sales_order_id',p_sales_order_id,'invoice_id',p_invoice_id);
end $$;
revoke all on function public.main_workspace_link_sales_order_invoice(text,uuid,uuid) from public,anon;
grant execute on function public.main_workspace_link_sales_order_invoice(text,uuid,uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.main_workspace_list_sales_documents(p_workspace_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid();v_rows jsonb;v_challans jsonb;v_notes jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',so.id,'order_number',so.order_number,'client_name',so.client_name,'client_id',so.client_id,'source_quotation_id',so.source_quotation_id,'shipping_amount',so.shipping_amount,'discount_amount',so.discount_amount,'adjustments_amount',so.adjustments_amount,'quotation_number',(select q.number from public.quotations q where q.workspace_id=p_workspace_id and q.id=so.source_quotation_id),'linked_invoices',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'number',i.number,'status',i.status,'total',i.total,'currency',i.currency) order by i.created_at desc),'[]'::jsonb) from public.sales_order_invoice_links link join public.invoices i on i.workspace_id=link.workspace_id and i.id=link.invoice_id where link.workspace_id=p_workspace_id and link.sales_order_id=so.id),'currency_code',so.currency_code,'status',so.status,'order_date',so.order_date,'expected_date',so.expected_date,'billing_address',so.billing_address,'shipping_address',so.shipping_address,'subtotal',so.subtotal,'tax_total',so.tax_total,'total',so.total,'created_at',so.created_at,'items',(select coalesce(jsonb_agg(jsonb_build_object(
  'id',si.id,'stock_id',si.stock_id,'description',si.description,'quantity',si.quantity,'unit_price',si.unit_price,'tax_rate',si.tax_rate,'line_subtotal',si.line_subtotal,'line_tax',si.line_tax,'line_total',si.line_total,
  'delivered_quantity',coalesce((select sum(dci.quantity) from public.delivery_challan_items dci join public.delivery_challans dc
    on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
    where dci.workspace_id=p_workspace_id and dc.workspace_id=p_workspace_id and dci.sales_order_item_id=si.id and dc.status in ('dispatched','received')),0),
  'reserved_quantity',coalesce((select sum(dci.quantity) from public.delivery_challan_items dci join public.delivery_challans dc
    on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
    where dci.workspace_id=p_workspace_id and dc.workspace_id=p_workspace_id and dci.sales_order_item_id=si.id and dc.status in ('draft','dispatched','received')),0)
 ) order by si.id),'[]'::jsonb) from public.sales_order_items si where si.workspace_id=p_workspace_id and si.sales_order_id=so.id)) order by so.created_at desc),'[]'::jsonb)
 into v_rows from public.sales_orders so where so.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',dc.id,'challan_number',dc.challan_number,'sales_order_id',dc.sales_order_id,'client_name',dc.client_name,'dispatch_date',dc.dispatch_date,'delivery_address',dc.delivery_address,'transporter_name',dc.transporter_name,'transporter_id',dc.transporter_id,'vehicle_number',dc.vehicle_number,'tracking_reference',dc.tracking_reference,'status',dc.status,'created_at',dc.created_at,'items',(select coalesce(jsonb_agg(jsonb_build_object('description',dci.description,'quantity',dci.quantity) order by dci.id),'[]'::jsonb) from public.delivery_challan_items dci where dci.workspace_id=p_workspace_id and dci.delivery_challan_id=dc.id)) order by dc.created_at desc),'[]'::jsonb)
 into v_challans from public.delivery_challans dc where dc.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'note_number',n.note_number,'invoice_id',n.invoice_id,'invoice_number',i.number,'note_type',n.note_type,'reason',n.reason,'amount',n.amount,'taxable_amount',n.taxable_amount,'tax_amount',n.tax_amount,'currency_code',n.currency_code,'status',n.status,'created_at',n.created_at) order by n.created_at desc),'[]'::jsonb)
 into v_notes from public.credit_debit_notes n join public.invoices i on i.workspace_id=n.workspace_id and i.id=n.invoice_id where n.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'sales_orders',v_rows,'delivery_challans',v_challans,'credit_debit_notes',v_notes);
end; $function$;


commit;
