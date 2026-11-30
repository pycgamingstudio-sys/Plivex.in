-- Part 1 procurement control: link supplier bills to received purchase orders and
-- enforce configurable three-way matching before posting. Legacy unlinked bills remain valid.
begin;

create table if not exists global.purchase_match_policies (
  workspace_id uuid primary key references global.workspaces(id) on delete cascade,
  quantity_tolerance numeric(8,4) not null default 0 check(quantity_tolerance between 0 and 100),
  price_tolerance_bps integer not null default 0 check(price_tolerance_bps between 0 and 10000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists global.purchase_bill_order_links (
  workspace_id uuid not null,
  purchase_bill_id uuid not null,
  purchase_order_id uuid not null,
  linked_by uuid not null references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now(),
  primary key(workspace_id,purchase_bill_id),
  foreign key(workspace_id,purchase_bill_id) references global.purchase_bills(workspace_id,id) on delete restrict,
  foreign key(workspace_id,purchase_order_id) references global.purchase_orders(workspace_id,id) on delete restrict
);
create index if not exists global_purchase_bill_order_links_order_idx
  on global.purchase_bill_order_links(workspace_id,purchase_order_id);

create table if not exists global.purchase_bill_match_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  purchase_bill_id uuid not null,
  purchase_order_id uuid not null,
  decision text not null check(decision in ('override_approved')),
  reason text not null check(length(btrim(reason)) between 10 and 1000),
  decided_by uuid not null references auth.users(id) on delete restrict,
  decided_at timestamptz not null default now(),
  unique(workspace_id,id),
  foreign key(workspace_id,purchase_bill_id) references global.purchase_bills(workspace_id,id) on delete restrict,
  foreign key(workspace_id,purchase_order_id) references global.purchase_orders(workspace_id,id) on delete restrict
);

alter table global.purchase_match_policies enable row level security;
alter table global.purchase_bill_order_links enable row level security;
alter table global.purchase_bill_match_reviews enable row level security;
revoke all on global.purchase_match_policies,global.purchase_bill_order_links,global.purchase_bill_match_reviews from public,anon,authenticated;
grant select on global.purchase_match_policies,global.purchase_bill_order_links,global.purchase_bill_match_reviews to authenticated;
grant all on global.purchase_match_policies,global.purchase_bill_order_links,global.purchase_bill_match_reviews to service_role;

create or replace function public.global_set_purchase_match_policy(
  p_user_id uuid,p_workspace_id uuid,p_quantity_tolerance numeric,p_price_tolerance_bps integer
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_role text;
begin
 if p_user_id is null or p_workspace_id is null or p_quantity_tolerance is null
   or p_quantity_tolerance not between 0 and 100 or p_price_tolerance_bps is null
   or p_price_tolerance_bps not between 0 and 10000 then
   return jsonb_build_object('ok',false,'reason','invalid_policy');
 end if;
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 insert into global.purchase_match_policies(workspace_id,quantity_tolerance,price_tolerance_bps,updated_by,updated_at)
 values(p_workspace_id,p_quantity_tolerance,p_price_tolerance_bps,p_user_id,now())
 on conflict(workspace_id) do update set quantity_tolerance=excluded.quantity_tolerance,
  price_tolerance_bps=excluded.price_tolerance_bps,updated_by=excluded.updated_by,updated_at=now();
 return jsonb_build_object('ok',true,'quantity_tolerance',p_quantity_tolerance,'price_tolerance_bps',p_price_tolerance_bps);
end;
$$;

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
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','manager','accountant') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':purchase-bill-link:'||p_purchase_bill_id::text,0));
 select * into v_bill from global.purchase_bills where workspace_id=p_workspace_id and id=p_purchase_bill_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_not_found'); end if;
 if v_bill.status<>'draft' then return jsonb_build_object('ok',false,'reason','bill_not_draft'); end if;
 select * into v_order from global.purchase_orders where workspace_id=p_workspace_id and id=p_purchase_order_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;
 select name into v_supplier_name from global.suppliers where workspace_id=p_workspace_id and id=v_bill.supplier_id;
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
 insert into global.purchase_bill_order_links(workspace_id,purchase_bill_id,purchase_order_id,linked_by)
 values(p_workspace_id,p_purchase_bill_id,p_purchase_order_id,p_user_id);
 return jsonb_build_object('ok',true,'duplicate',false,'purchase_order_id',p_purchase_order_id);
end;
$$;

create or replace function global.enforce_purchase_bill_three_way_match()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare
 v_link global.purchase_bill_order_links%rowtype; v_policy global.purchase_match_policies%rowtype;
 v_order global.purchase_orders%rowtype; v_supplier text; v_bad boolean; v_override boolean;
begin
 if old.status is distinct from new.status and new.status='posted' then
  select * into v_link from global.purchase_bill_order_links where workspace_id=new.workspace_id and purchase_bill_id=new.id;
  if found then
   select * into v_order from global.purchase_orders where workspace_id=new.workspace_id and id=v_link.purchase_order_id for update;
   if not found then raise exception 'purchase_order_missing'; end if;
   select name into v_supplier from global.suppliers where workspace_id=new.workspace_id and id=new.supplier_id;
   if lower(trim(v_supplier))<>lower(trim(v_order.supplier_name)) then raise exception 'three_way_supplier_mismatch'; end if;
   if new.currency_code<>v_order.currency_code then raise exception 'three_way_currency_mismatch'; end if;
   select * into v_policy from global.purchase_match_policies where workspace_id=new.workspace_id;
   if not found then v_policy.quantity_tolerance:=0; v_policy.price_tolerance_bps:=0; end if;
   select exists(
    select 1 from (
      select bl.product_id,sum(bl.quantity) billed_qty,
        sum(bl.line_total_minor)::numeric/nullif(sum(bl.quantity),0) billed_unit_cost
      from global.purchase_bill_lines bl where bl.workspace_id=new.workspace_id and bl.purchase_bill_id=new.id
      group by bl.product_id
    ) billed
    left join lateral (
      select coalesce((select sum(ri.quantity)
        from global.purchase_order_items poi
        join global.purchase_receipt_items ri on ri.workspace_id=poi.workspace_id and ri.purchase_order_item_id=poi.id
        join global.purchase_receipts pr on pr.workspace_id=ri.workspace_id and pr.id=ri.receipt_id and pr.purchase_order_id=v_order.id
        where poi.workspace_id=new.workspace_id and poi.purchase_order_id=v_order.id and poi.product_id=billed.product_id),0) accepted_qty,
        (select sum(poi.quantity_ordered*poi.unit_cost_minor)::numeric/nullif(sum(poi.quantity_ordered),0)
         from global.purchase_order_items poi
         where poi.workspace_id=new.workspace_id and poi.purchase_order_id=v_order.id and poi.product_id=billed.product_id) po_unit_cost
    ) po on true
    where coalesce(po.accepted_qty,0)*(1+(v_policy.quantity_tolerance/100.0))<billed.billed_qty
       or po.po_unit_cost is null
       or abs(billed.billed_unit_cost-po.po_unit_cost)*10000>greatest(po.po_unit_cost,1)*v_policy.price_tolerance_bps
   ) into v_bad;
   select exists(select 1 from global.purchase_bill_match_reviews r where r.workspace_id=new.workspace_id
     and r.purchase_bill_id=new.id and r.purchase_order_id=v_order.id and r.decision='override_approved') into v_override;
   if v_bad and not v_override then raise exception 'three_way_match_failed'; end if;
  end if;
 end if;
 return new;
end;
$$;
drop trigger if exists global_purchase_bill_three_way_match on global.purchase_bills;
create trigger global_purchase_bill_three_way_match before update of status on global.purchase_bills
for each row execute function global.enforce_purchase_bill_three_way_match();

create or replace function public.global_review_purchase_bill_match(
 p_user_id uuid,p_workspace_id uuid,p_purchase_bill_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_role text; v_link global.purchase_bill_order_links%rowtype; v_bill global.purchase_bills%rowtype;
begin
 if p_user_id is null or p_workspace_id is null or p_purchase_bill_id is null
   or p_reason is null or length(btrim(p_reason)) not between 10 and 1000 then
  return jsonb_build_object('ok',false,'reason','invalid_override');
 end if;
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=p_user_id and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_bill from global.purchase_bills
  where workspace_id=p_workspace_id and id=p_purchase_bill_id for update;
 if not found or v_bill.status<>'draft' then return jsonb_build_object('ok',false,'reason','purchase_not_draft'); end if;
 select * into v_link from global.purchase_bill_order_links
  where workspace_id=p_workspace_id and purchase_bill_id=p_purchase_bill_id;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_order_link_missing'); end if;
 insert into global.purchase_bill_match_reviews(workspace_id,purchase_bill_id,purchase_order_id,decision,reason,decided_by)
 values(p_workspace_id,p_purchase_bill_id,v_link.purchase_order_id,'override_approved',btrim(p_reason),p_user_id);
 return jsonb_build_object('ok',true,'reviewed',true);
end;
$$;

revoke all on function global.enforce_purchase_bill_three_way_match() from public,anon,authenticated;
revoke all on function public.global_set_purchase_match_policy(uuid,uuid,numeric,integer) from public,anon,authenticated;
revoke all on function public.global_link_purchase_bill_to_order(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.global_review_purchase_bill_match(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.global_set_purchase_match_policy(uuid,uuid,numeric,integer) to service_role;
grant execute on function public.global_link_purchase_bill_to_order(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.global_review_purchase_bill_match(uuid,uuid,uuid,text) to service_role;

comment on table global.purchase_bill_order_links is 'Explicit supplier bill to PO links; linked bills must pass supplier, currency, accepted-receipt quantity and PO unit-cost checks before posting.';
comment on table global.purchase_match_policies is 'Workspace-configurable three-way match tolerances; only workspace owners/admins can change them.';
comment on table global.purchase_bill_match_reviews is 'Append-only reasoned administrator overrides for procurement matching exceptions.';

commit;
