-- Normalize supplier identity on purchase orders without breaking legacy name-only orders.
begin;
alter table global.purchase_orders add column if not exists supplier_id uuid;
update global.purchase_orders po set supplier_id=s.id
from global.suppliers s
where s.workspace_id=po.workspace_id and lower(trim(s.name))=lower(trim(po.supplier_name))
 and po.supplier_id is null;
do $$
begin
 if not exists(select 1 from pg_constraint where conname='purchase_orders_workspace_supplier_fk') then
  alter table global.purchase_orders add constraint purchase_orders_workspace_supplier_fk
   foreign key(workspace_id,supplier_id) references global.suppliers(workspace_id,id) on delete restrict;
 end if;
end $$;
create index if not exists global_purchase_orders_supplier_idx
 on global.purchase_orders(workspace_id,supplier_id) where supplier_id is not null;

create or replace function public.global_link_purchase_bill_to_order(
 p_user_id uuid,p_workspace_id uuid,p_purchase_bill_id uuid,p_purchase_order_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_role text; v_bill global.purchase_bills%rowtype; v_order global.purchase_orders%rowtype;
 v_supplier_name text; v_existing global.purchase_bill_order_links%rowtype;
begin
 if p_user_id is null or p_workspace_id is null or p_purchase_bill_id is null or p_purchase_order_id is null then
  return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members where workspace_id=p_workspace_id
  and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager','accountant') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':purchase-bill-link:'||p_purchase_bill_id::text,0));
 select * into v_bill from global.purchase_bills where workspace_id=p_workspace_id and id=p_purchase_bill_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_not_found'); end if;
 if v_bill.status<>'draft' then return jsonb_build_object('ok',false,'reason','bill_not_draft'); end if;
 select * into v_order from global.purchase_orders where workspace_id=p_workspace_id and id=p_purchase_order_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;
 select name into v_supplier_name from global.suppliers where workspace_id=p_workspace_id and id=v_bill.supplier_id;
 if v_order.supplier_id is not null and v_order.supplier_id<>v_bill.supplier_id then
  return jsonb_build_object('ok',false,'reason','supplier_identity_mismatch');
 end if;
 if lower(trim(v_supplier_name))<>lower(trim(v_order.supplier_name)) then
  return jsonb_build_object('ok',false,'reason','supplier_mismatch');
 end if;
 if v_order.currency_code<>v_bill.currency_code then return jsonb_build_object('ok',false,'reason','currency_mismatch'); end if;
 select * into v_existing from global.purchase_bill_order_links
  where workspace_id=p_workspace_id and purchase_bill_id=p_purchase_bill_id;
 if found then
  if v_existing.purchase_order_id=p_purchase_order_id then
   return jsonb_build_object('ok',true,'duplicate',true,'purchase_order_id',p_purchase_order_id);
  end if;
  return jsonb_build_object('ok',false,'reason','bill_already_linked');
 end if;
 if not exists(select 1 from global.purchase_bill_lines where workspace_id=p_workspace_id and purchase_bill_id=p_purchase_bill_id) then
  return jsonb_build_object('ok',false,'reason','bill_lines_missing');
 end if;
 update global.purchase_orders set supplier_id=v_bill.supplier_id
  where workspace_id=p_workspace_id and id=p_purchase_order_id and supplier_id is null;
 insert into global.purchase_bill_order_links(workspace_id,purchase_bill_id,purchase_order_id,linked_by)
 values(p_workspace_id,p_purchase_bill_id,p_purchase_order_id,p_user_id);
 return jsonb_build_object('ok',true,'duplicate',false,'purchase_order_id',p_purchase_order_id,'supplier_id',v_bill.supplier_id);
end;
$$;

create or replace function global.guard_purchase_order_supplier_identity()
returns trigger language plpgsql set search_path=pg_catalog,global
as $$
begin
 if old.supplier_id is not null and new.supplier_id is distinct from old.supplier_id then
  raise exception using errcode='55000',message='purchase_order_supplier_identity_immutable';
 end if;
 if exists(select 1 from global.purchase_receipts r where r.workspace_id=old.workspace_id and r.purchase_order_id=old.id)
  and new.supplier_id is distinct from old.supplier_id then
  raise exception using errcode='55000',message='purchase_order_supplier_has_receipts';
 end if;
 return new;
end;
$$;
drop trigger if exists global_purchase_order_supplier_identity_guard on global.purchase_orders;
create trigger global_purchase_order_supplier_identity_guard before update of supplier_id on global.purchase_orders
 for each row execute function global.guard_purchase_order_supplier_identity();

revoke all on function public.global_link_purchase_bill_to_order(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_link_purchase_bill_to_order(uuid,uuid,uuid,uuid) to service_role;
revoke all on function global.guard_purchase_order_supplier_identity() from public,anon,authenticated;
commit;
