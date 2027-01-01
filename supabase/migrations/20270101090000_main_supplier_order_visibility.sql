-- Include approved Main Workspace orders while preserving existing supplier access.
CREATE OR REPLACE FUNCTION public.main_workspace_supplier_portal_orders()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'global'
AS $function$
 select coalesce(jsonb_agg(to_jsonb(rows) order by rows.order_date desc,rows.id),'[]'::jsonb)
 from (
   select po.id,w.name as workspace_name,s.name as supplier_name,
     po.supplier_reference,po.order_date,po.expected_date,po.status,po.currency_code,
     po.subtotal_minor::text as subtotal_minor,
     (select count(*) from global.purchase_receipts r where r.workspace_id=po.workspace_id and r.purchase_order_id=po.id) as receipts
   from global.purchase_orders po
   join global.suppliers s on (s.workspace_id,s.id)=(po.workspace_id,po.supplier_id)
   join global.supplier_onboarding_profiles p on (p.workspace_id,p.supplier_id)=(s.workspace_id,s.id)
   join global.workspaces w on w.id=po.workspace_id
   join auth.users u on u.id=auth.uid() and u.email_confirmed_at is not null
     and lower(u.email)=lower(p.email) and lower(u.email)=lower(s.email)
   where p.status='approved' and po.status<>'draft'
   union all
   select po.id,w.name as workspace_name,s.supplier_name,
     po.supplier_reference,po.order_date,po.expected_date,po.status,
     coalesce(po.currency_code,w.currency_code) as currency_code,
     (select round(sum(i.quantity_ordered*i.unit_cost)*100)::bigint::text
        from public.purchase_order_items i
       where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id) as subtotal_minor,
     (select count(*) from public.purchase_receipts r
       where r.workspace_id=po.workspace_id and r.purchase_order_id=po.id) as receipts
   from public.purchase_orders po
   join public.suppliers s on s.workspace_id=po.workspace_id and s.id=po.supplier_id
   join public.workspaces w on w.id=po.workspace_id
   join auth.users u on u.id=auth.uid() and u.email_confirmed_at is not null
     and lower(u.email)=lower(s.contact_email) and btrim(u.email)<>''
   where s.status='approved' and po.approval_status='approved'
     and po.status in ('ordered','partially_received','received')
     and exists (select 1 from public.purchase_order_items i
                  where i.workspace_id=po.workspace_id and i.purchase_order_id=po.id)
   order by order_date desc,id
   limit 100
 ) rows;
$function$;
revoke all on function public.main_workspace_supplier_portal_orders() from public, anon;
grant execute on function public.main_workspace_supplier_portal_orders() to authenticated, service_role;
