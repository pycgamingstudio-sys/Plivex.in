-- Correct the three-way match to use immutable receipt rows as the accepted-quantity
-- source of truth, aggregate duplicate product lines, and prevent duplicate supplier bills.
begin;

create or replace function global.enforce_purchase_bill_three_way_match()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare
 v_link global.purchase_bill_order_links%rowtype;
 v_policy global.purchase_match_policies%rowtype;
 v_order global.purchase_orders%rowtype;
 v_supplier text;
 v_bad boolean;
 v_override boolean;
begin
 if old.status is distinct from new.status and new.status='posted' then
  select * into v_link from global.purchase_bill_order_links
   where workspace_id=new.workspace_id and purchase_bill_id=new.id;
  if found then
   select * into v_order from global.purchase_orders
    where workspace_id=new.workspace_id and id=v_link.purchase_order_id for update;
   if not found then raise exception 'purchase_order_missing'; end if;
   select name into v_supplier from global.suppliers where workspace_id=new.workspace_id and id=new.supplier_id;
   if lower(trim(v_supplier))<>lower(trim(v_order.supplier_name)) then raise exception 'three_way_supplier_mismatch'; end if;
   if new.currency_code<>v_order.currency_code then raise exception 'three_way_currency_mismatch'; end if;
   if nullif(btrim(new.supplier_invoice_number),'') is null then
    raise exception 'supplier_invoice_number_required';
   end if;
   select * into v_policy from global.purchase_match_policies where workspace_id=new.workspace_id;
   if not found then
    v_policy.quantity_tolerance:=0;
    v_policy.price_tolerance_bps:=0;
   end if;
   -- Compare each billed product total with accepted GRN quantity and weighted PO price.
   -- Receipt rows, not the mutable PO summary counter, are the evidence of accepted goods.
   select exists(
    select 1
    from (
      select bl.product_id,sum(bl.quantity) as billed_qty,
        sum(bl.line_total_minor)::numeric/nullif(sum(bl.quantity),0) as billed_unit_cost
      from global.purchase_bill_lines bl
      where bl.workspace_id=new.workspace_id and bl.purchase_bill_id=new.id
      group by bl.product_id
    ) billed
    left join lateral (
      select coalesce((select sum(ri.quantity)
        from global.purchase_order_items poi
        join global.purchase_receipt_items ri
          on ri.workspace_id=poi.workspace_id and ri.purchase_order_item_id=poi.id
        join global.purchase_receipts pr
          on pr.workspace_id=ri.workspace_id and pr.id=ri.receipt_id
         and pr.purchase_order_id=v_order.id
        where poi.workspace_id=new.workspace_id and poi.purchase_order_id=v_order.id
          and poi.product_id=billed.product_id),0) as accepted_qty,
        coalesce((select sum(prior_line.quantity)
          from global.purchase_bill_order_links prior_link
          join global.purchase_bills prior_bill
            on prior_bill.workspace_id=prior_link.workspace_id
           and prior_bill.id=prior_link.purchase_bill_id
          join global.purchase_bill_lines prior_line
            on prior_line.workspace_id=prior_bill.workspace_id
           and prior_line.purchase_bill_id=prior_bill.id
          where prior_link.workspace_id=new.workspace_id
            and prior_link.purchase_order_id=v_order.id
            and prior_bill.id<>new.id
            and prior_bill.status in ('posted','partially_paid','paid')
            and prior_line.product_id=billed.product_id),0) as previously_billed_qty,
        (select sum(poi.quantity_ordered*poi.unit_cost_minor)::numeric/nullif(sum(poi.quantity_ordered),0)
         from global.purchase_order_items poi
         where poi.workspace_id=new.workspace_id and poi.purchase_order_id=v_order.id
           and poi.product_id=billed.product_id) as po_unit_cost
    ) po on true
    where coalesce(po.accepted_qty,0)*(1+(v_policy.quantity_tolerance/100.0))
            < billed.billed_qty+coalesce(po.previously_billed_qty,0)
       or po.po_unit_cost is null
       or abs(billed.billed_unit_cost-po.po_unit_cost)*10000
          > greatest(po.po_unit_cost,1)*v_policy.price_tolerance_bps
   ) into v_bad;
   select exists(select 1 from global.purchase_bill_match_reviews r
     where r.workspace_id=new.workspace_id and r.purchase_bill_id=new.id
       and r.purchase_order_id=v_order.id and r.decision='override_approved') into v_override;
   if v_bad and not v_override then raise exception 'three_way_match_failed'; end if;
  end if;
 end if;
 return new;
end;
$$;

create or replace function global.guard_duplicate_posted_supplier_invoice()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
begin
 if old.status is distinct from new.status and new.status in ('posted','partially_paid','paid') then
  if exists(
    select 1 from global.purchase_bills other
    where other.workspace_id=new.workspace_id and other.supplier_id=new.supplier_id
      and lower(regexp_replace(trim(other.supplier_invoice_number),'[[:space:]]+',' ','g'))
        = lower(regexp_replace(trim(new.supplier_invoice_number),'[[:space:]]+',' ','g'))
      and other.id<>new.id and other.status in ('posted','partially_paid','paid')
  ) then
    raise exception 'duplicate_supplier_invoice';
  end if;
 end if;
 return new;
end;
$$;
drop trigger if exists global_purchase_bill_duplicate_supplier_invoice on global.purchase_bills;
create trigger global_purchase_bill_duplicate_supplier_invoice
before update of status on global.purchase_bills
for each row execute function global.guard_duplicate_posted_supplier_invoice();
revoke all on function global.guard_duplicate_posted_supplier_invoice() from public,anon,authenticated;
comment on function global.enforce_purchase_bill_three_way_match() is 'Validates linked supplier bills against PO pricing and accepted goods-receipt ledger rows before posting.';

commit;
