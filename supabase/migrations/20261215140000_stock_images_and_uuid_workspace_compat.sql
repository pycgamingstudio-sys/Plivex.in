begin;
alter table public.stock add column if not exists image_path text;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('product-images','product-images',false,3145728,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists product_images_workspace_read on storage.objects;
create policy product_images_workspace_read on storage.objects for select to authenticated
using (bucket_id='product-images' and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'employee'::app_role,'storekeeper'::app_role,'accountant'::app_role]));
drop policy if exists product_images_workspace_upload on storage.objects;
create policy product_images_workspace_upload on storage.objects for insert to authenticated
with check (bucket_id='product-images' and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]));
drop policy if exists product_images_workspace_update on storage.objects;
create policy product_images_workspace_update on storage.objects for update to authenticated
using (bucket_id='product-images' and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]))
with check (bucket_id='product-images' and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]));
drop policy if exists product_images_workspace_delete on storage.objects;
create policy product_images_workspace_delete on storage.objects for delete to authenticated
using (bucket_id='product-images' and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]));
create or replace function public.main_workspace_list_bank_allocation_invoices(p_workspace_id text)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare v_user uuid:=auth.uid(); v_workspace uuid; v_invoices jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  begin v_workspace:=regexp_replace(p_workspace_id, '^WS-', '', 'i')::uuid; exception when others then return jsonb_build_object('ok',false,'reason','workspace_not_found'); end;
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
  where i.workspace_id=v_workspace
    and i.status in ('issued','partially_paid','overdue')
    and i.total_minor>i.amount_paid_minor;
  return jsonb_build_object('ok',true,'invoices',v_invoices);
end;
$function$;
create or replace function public.main_workspace_list_bank_allocation_bills(p_workspace_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,global as $function$
declare v_user uuid:=auth.uid();v_workspace uuid;v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 begin v_workspace:=regexp_replace(p_workspace_id, '^WS-', '', 'i')::uuid; exception when others then return jsonb_build_object('ok',false,'reason','workspace_not_found'); end;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',b.id,'supplier_id',b.supplier_id,'supplier_name',coalesce(s.name,''),
  'currency_code',b.currency_code,'base_currency_code',b.base_currency_code,
  'total_minor',b.total_minor,'amount_paid_minor',b.amount_paid_minor,
  'outstanding_minor',b.total_minor-b.amount_paid_minor,'purchase_date',b.purchase_date
 ) order by b.due_date nulls last,b.purchase_date),'[]'::jsonb)
 into v_rows
 from global.purchase_bills b
 left join global.suppliers s on s.workspace_id=b.workspace_id and s.id=b.supplier_id
 where b.workspace_id=v_workspace
   and lower(coalesce(b.status,'')) not in ('draft','cancelled','canceled','void','paid')
   and b.total_minor>b.amount_paid_minor;
 return jsonb_build_object('ok',true,'bills',v_rows);
end;$function$;
commit;
