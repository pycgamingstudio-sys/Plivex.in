-- Expose draft-reserved delivery quantities so the UI never overbooks a sales order.
begin;
create or replace function public.main_workspace_list_sales_documents(p_workspace_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;v_challans jsonb;v_notes jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',so.id,'order_number',so.order_number,'client_name',so.client_name,'currency_code',so.currency_code,'status',so.status,'order_date',so.order_date,'expected_date',so.expected_date,'subtotal',so.subtotal,'tax_total',so.tax_total,'total',so.total,'created_at',so.created_at,'items',(select coalesce(jsonb_agg(jsonb_build_object(
  'id',si.id,'stock_id',si.stock_id,'description',si.description,'quantity',si.quantity,'unit_price',si.unit_price,'tax_rate',si.tax_rate,'line_total',si.line_total,
  'delivered_quantity',coalesce((select sum(dci.quantity) from public.delivery_challan_items dci join public.delivery_challans dc
    on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
    where dci.workspace_id=p_workspace_id and dc.workspace_id=p_workspace_id and dci.sales_order_item_id=si.id and dc.status in ('dispatched','received')),0),
  'reserved_quantity',coalesce((select sum(dci.quantity) from public.delivery_challan_items dci join public.delivery_challans dc
    on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
    where dci.workspace_id=p_workspace_id and dc.workspace_id=p_workspace_id and dci.sales_order_item_id=si.id and dc.status in ('draft','dispatched','received')),0)
 ) order by si.id),'[]'::jsonb) from public.sales_order_items si where si.workspace_id=p_workspace_id and si.sales_order_id=so.id)) order by so.created_at desc),'[]'::jsonb)
 into v_rows from public.sales_orders so where so.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',dc.id,'challan_number',dc.challan_number,'sales_order_id',dc.sales_order_id,'client_name',dc.client_name,'dispatch_date',dc.dispatch_date,'status',dc.status,'created_at',dc.created_at,'items',(select coalesce(jsonb_agg(jsonb_build_object('description',dci.description,'quantity',dci.quantity) order by dci.id),'[]'::jsonb) from public.delivery_challan_items dci where dci.workspace_id=p_workspace_id and dci.delivery_challan_id=dc.id)) order by dc.created_at desc),'[]'::jsonb)
 into v_challans from public.delivery_challans dc where dc.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'note_number',n.note_number,'invoice_id',n.invoice_id,'invoice_number',i.number,'note_type',n.note_type,'reason',n.reason,'amount',n.amount,'currency_code',n.currency_code,'status',n.status,'created_at',n.created_at) order by n.created_at desc),'[]'::jsonb)
 into v_notes from public.credit_debit_notes n join public.invoices i on i.workspace_id=n.workspace_id and i.id=n.invoice_id where n.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'sales_orders',v_rows,'delivery_challans',v_challans,'credit_debit_notes',v_notes);
end; $function$;
revoke all on function public.main_workspace_list_sales_documents(text) from public,anon;
grant execute on function public.main_workspace_list_sales_documents(text) to authenticated;

commit;
