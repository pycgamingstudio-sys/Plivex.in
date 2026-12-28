CREATE OR REPLACE FUNCTION public.main_workspace_party_balance_reconciliation(p_workspace_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'global'
AS $function$
declare
 v_user uuid:=auth.uid();v_workspace uuid;v_ar jsonb;v_ap jsonb;v_ar_totals jsonb;v_ap_totals jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_workspace_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    v_workspace:=p_workspace_id::uuid;
  else
    -- Only an explicit link and accounting access on both sides can resolve a text ID.
    if not public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]) then
      return jsonb_build_object('ok',false,'reason','forbidden');
    end if;
    v_workspace:=public.main_workspace_linked_ledger_id(p_workspace_id,v_user);
    if v_workspace is null then
      return jsonb_build_object('ok',false,'reason','workspace_not_found');
    end if;
    if not exists (select 1 from global.workspace_members m
       where m.workspace_id=v_workspace and m.user_id=v_user and m.status='active'
       and m.role::text in ('owner','admin','manager','accountant')) then
      return jsonb_build_object('ok',false,'reason','forbidden');
    end if;
  end if;
 if not exists(select 1 from global.workspace_members where workspace_id=v_workspace and user_id=v_user and status='active') then
  return jsonb_build_object('ok',false,'reason','global_workspace_membership_required');
 end if;

 with payment_totals as(
  select workspace_id,invoice_id,sum(amount_minor)::bigint ledger_paid_minor
  from global.invoice_payments where workspace_id=v_workspace group by workspace_id,invoice_id
 ), refund_totals as(
  select workspace_id,invoice_id,sum(amount_minor)::bigint refunded_minor
  from global.invoice_refunds where workspace_id=v_workspace group by workspace_id,invoice_id
 ), ar as(
  select i.client_id,coalesce(c.name,'Unknown customer') party_name,i.currency_code,
   sum(i.total_minor)::bigint invoiced_minor,
   sum(i.amount_paid_minor)::bigint cached_paid_minor,
   sum(coalesce(p.ledger_paid_minor,0))::bigint ledger_paid_minor,
   sum(coalesce(r.refunded_minor,0))::bigint refunded_minor,
   sum(greatest(i.total_minor-i.amount_paid_minor,0))::bigint outstanding_minor
  from global.invoices i
  left join global.clients c on c.workspace_id=i.workspace_id and c.id=i.client_id
  left join payment_totals p on p.workspace_id=i.workspace_id and p.invoice_id=i.id
  left join refund_totals r on r.workspace_id=i.workspace_id and r.invoice_id=i.id
  where i.workspace_id=v_workspace and lower(coalesce(i.status,'')) not in ('draft','cancelled','canceled','void')
  group by i.client_id,c.name,i.currency_code
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'party_id',client_id,'party_name',party_name,'currency_code',currency_code,
  'invoiced_minor',invoiced_minor,'cached_paid_minor',cached_paid_minor,
  'ledger_paid_minor',ledger_paid_minor,'refunded_minor',refunded_minor,
  'outstanding_minor',outstanding_minor,
  'ledger_difference_minor',cached_paid_minor-ledger_paid_minor
 ) order by currency_code,party_name),'[]'::jsonb)
 into v_ar from ar;

 with payment_totals as(
  select workspace_id,purchase_bill_id,sum(amount_minor)::bigint ledger_paid_minor
  from global.purchase_bill_payments where workspace_id=v_workspace group by workspace_id,purchase_bill_id
 ), ap as(
  select b.supplier_id,coalesce(s.name,'Unknown supplier') party_name,b.currency_code,
   sum(coalesce(b.total_minor,0))::bigint billed_minor,
   sum(b.amount_paid_minor)::bigint cached_paid_minor,
   sum(coalesce(p.ledger_paid_minor,0))::bigint ledger_paid_minor,
   sum(greatest(coalesce(b.total_minor,0)-b.amount_paid_minor,0))::bigint outstanding_minor
  from global.purchase_bills b
  left join global.suppliers s on s.workspace_id=b.workspace_id and s.id=b.supplier_id
  left join payment_totals p on p.workspace_id=b.workspace_id and p.purchase_bill_id=b.id
  where b.workspace_id=v_workspace and lower(coalesce(b.status,'')) not in ('draft','cancelled','canceled','void')
  group by b.supplier_id,s.name,b.currency_code
 ), credits as(
  select supplier_id,min(supplier_name) credit_name,currency_code,sum(amount_minor)::bigint supplier_credit_minor
  from global.supplier_credit_notes
  where workspace_id=v_workspace and status='issued'
  group by supplier_id,currency_code,case when supplier_id is null then supplier_name end
 ), combined as(
  select coalesce(a.supplier_id,c.supplier_id) supplier_id,
    coalesce(a.party_name,s.name,c.credit_name,'Unknown supplier') party_name,
    coalesce(a.currency_code,c.currency_code) currency_code,
    coalesce(a.billed_minor,0) billed_minor,coalesce(a.cached_paid_minor,0) cached_paid_minor,
    coalesce(a.ledger_paid_minor,0) ledger_paid_minor,coalesce(a.outstanding_minor,0) outstanding_minor,
    coalesce(c.supplier_credit_minor,0) supplier_credit_minor
  from ap a full join credits c on a.supplier_id=c.supplier_id and a.currency_code=c.currency_code
  left join global.suppliers s on s.id=c.supplier_id and s.workspace_id=v_workspace
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'party_id',ap.supplier_id,'party_name',ap.party_name,'currency_code',ap.currency_code,
  'billed_minor',ap.billed_minor,'cached_paid_minor',ap.cached_paid_minor,
  'ledger_paid_minor',ap.ledger_paid_minor,'outstanding_minor',ap.outstanding_minor,
  'supplier_credit_minor',ap.supplier_credit_minor,
  'net_payable_after_credits_minor',greatest(0,ap.outstanding_minor-ap.supplier_credit_minor),
  'credit_surplus_minor',greatest(0,ap.supplier_credit_minor-ap.outstanding_minor),
  'ledger_difference_minor',ap.cached_paid_minor-ap.ledger_paid_minor
 ) order by ap.currency_code,ap.party_name),'[]'::jsonb)
 into v_ap from combined ap;

 select coalesce(jsonb_agg(jsonb_build_object('currency_code',currency_code,
  'invoiced_minor',invoiced_minor,'outstanding_minor',outstanding_minor,
  'ledger_difference_minor',ledger_difference_minor) order by currency_code),'[]'::jsonb)
 into v_ar_totals from(
  select currency_code,sum(invoiced_minor)::bigint invoiced_minor,
   sum(outstanding_minor)::bigint outstanding_minor,sum(ledger_difference_minor)::bigint ledger_difference_minor
  from jsonb_to_recordset(v_ar) as x(currency_code text,invoiced_minor bigint,outstanding_minor bigint,ledger_difference_minor bigint)
  group by currency_code
 ) q;
 select coalesce(jsonb_agg(jsonb_build_object('currency_code',currency_code,
  'billed_minor',billed_minor,'outstanding_minor',outstanding_minor,
  'supplier_credit_minor',supplier_credit_minor,'net_payable_after_credits_minor',net_payable_after_credits_minor,
  'ledger_difference_minor',ledger_difference_minor) order by currency_code),'[]'::jsonb)
 into v_ap_totals from(
  select currency_code,sum(billed_minor)::bigint billed_minor,
   sum(outstanding_minor)::bigint outstanding_minor,sum(supplier_credit_minor)::bigint supplier_credit_minor,
   sum(net_payable_after_credits_minor)::bigint net_payable_after_credits_minor,
   sum(ledger_difference_minor)::bigint ledger_difference_minor
  from jsonb_to_recordset(v_ap) as x(currency_code text,billed_minor bigint,outstanding_minor bigint,
   supplier_credit_minor bigint,net_payable_after_credits_minor bigint,ledger_difference_minor bigint)
  group by currency_code
 ) q;
 return jsonb_build_object('ok',true,'accounts_receivable',v_ar,'accounts_payable',v_ap,
  'ar_currency_totals',v_ar_totals,'ap_currency_totals',v_ap_totals);
end;$function$
;

CREATE OR REPLACE FUNCTION public.main_workspace_party_balance_aging(p_workspace_id text, p_as_of date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'global'
AS $function$
declare
  v_user uuid:=auth.uid();
  v_workspace uuid;
  v_global_role text;
  v_ar jsonb;
  v_ap jsonb;
begin
  if v_user is null or p_as_of is null then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_workspace_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    v_workspace:=p_workspace_id::uuid;
  else
    -- Only an explicit link and accounting access on both sides can resolve a text ID.
    if not public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]) then
      return jsonb_build_object('ok',false,'reason','forbidden');
    end if;
    v_workspace:=public.main_workspace_linked_ledger_id(p_workspace_id,v_user);
    if v_workspace is null then
      return jsonb_build_object('ok',false,'reason','workspace_not_found');
    end if;
    if not exists (select 1 from global.workspace_members m
       where m.workspace_id=v_workspace and m.user_id=v_user and m.status='active'
       and m.role::text in ('owner','admin','manager','accountant')) then
      return jsonb_build_object('ok',false,'reason','forbidden');
    end if;
  end if;

  -- Main Workspace identity is canonical in public.workspace_settings for
  -- India-style workspaces and in global.workspace_members for Global editions.
  -- Prefer an active Global membership when present; do not let a legacy public
  -- profile override an explicitly insufficient Global role.
  select wm.role::text into v_global_role
  from global.workspace_members wm
  where wm.workspace_id=v_workspace and wm.user_id=v_user and wm.status='active'
  limit 1;

  if v_global_role is not null then
    if v_global_role not in ('owner','admin','manager','accountant') then
      return jsonb_build_object('ok',false,'reason','forbidden');
    end if;
  elsif public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    null;
  elsif exists (select 1 from public.workspace_settings ws where ws.workspace_id=p_workspace_id) then
    return jsonb_build_object('ok',false,'reason','workspace_membership_required');
  else
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  with payment_totals as (
    select workspace_id,invoice_id,sum(amount_minor)::bigint ledger_paid_minor
    from global.invoice_payments
    where workspace_id=v_workspace
    group by workspace_id,invoice_id
  ), refund_totals as (
    select workspace_id,invoice_id,sum(amount_minor)::bigint ledger_refunded_minor
    from global.invoice_refunds
    where workspace_id=v_workspace
    group by workspace_id,invoice_id
  ), note_totals as (
    select workspace_id,invoice_id,
      sum(total_minor) filter(where note_type='credit' and status='issued')::bigint credit_note_minor,
      sum(total_minor) filter(where note_type='debit' and status='issued')::bigint debit_note_minor
    from global.credit_debit_notes
    where workspace_id=v_workspace
    group by workspace_id,invoice_id
  ), invoice_balances as (
    select i.client_id,coalesce(c.name,'Unknown customer') party_name,i.currency_code,i.due_date,
      greatest(0,i.total_minor-i.amount_paid_minor+coalesce(i.amount_refunded_minor,0)
        -coalesce(n.credit_note_minor,0)+coalesce(n.debit_note_minor,0))::bigint outstanding_minor,
      greatest(0,-(i.total_minor-i.amount_paid_minor+coalesce(i.amount_refunded_minor,0)
        -coalesce(n.credit_note_minor,0)+coalesce(n.debit_note_minor,0)))::bigint customer_credit_minor,
      coalesce(n.credit_note_minor,0)::bigint credit_note_minor,
      coalesce(n.debit_note_minor,0)::bigint debit_note_minor,
      coalesce(i.amount_refunded_minor,0)::bigint refunded_minor,
      (i.amount_paid_minor-coalesce(p.ledger_paid_minor,0))::bigint payment_ledger_difference_minor,
      (coalesce(i.amount_refunded_minor,0)-coalesce(r.ledger_refunded_minor,0))::bigint refund_ledger_difference_minor
    from global.invoices i
    left join global.clients c on c.workspace_id=i.workspace_id and c.id=i.client_id
    left join payment_totals p on p.workspace_id=i.workspace_id and p.invoice_id=i.id
    left join refund_totals r on r.workspace_id=i.workspace_id and r.invoice_id=i.id
    left join note_totals n on n.workspace_id=i.workspace_id and n.invoice_id=i.id
    where i.workspace_id=v_workspace
      and lower(coalesce(i.status,'')) not in ('draft','cancelled','canceled','void')
      and i.total_minor>0
  )
  , ar_groups as (
    select client_id,party_name,currency_code,
      sum(outstanding_minor) filter(where due_date is not null and due_date>=p_as_of)::bigint current_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date between 1 and 30)::bigint overdue_1_30_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date between 31 and 60)::bigint overdue_31_60_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date between 61 and 90)::bigint overdue_61_90_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date>90)::bigint overdue_91_plus_minor,
      sum(outstanding_minor) filter(where due_date is null)::bigint undated_minor,
      sum(outstanding_minor)::bigint outstanding_minor,
      sum(customer_credit_minor)::bigint customer_credit_minor,
      sum(credit_note_minor)::bigint credit_note_minor,
      sum(debit_note_minor)::bigint debit_note_minor,
      sum(refunded_minor)::bigint refunded_minor,
      sum(payment_ledger_difference_minor)::bigint payment_ledger_difference_minor,
      sum(refund_ledger_difference_minor)::bigint refund_ledger_difference_minor
    from invoice_balances
    group by client_id,party_name,currency_code
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'party_id',client_id,'party_name',party_name,'currency_code',currency_code,
    'current_minor',coalesce(current_minor,0),
    'overdue_1_30_minor',coalesce(overdue_1_30_minor,0),
    'overdue_31_60_minor',coalesce(overdue_31_60_minor,0),
    'overdue_61_90_minor',coalesce(overdue_61_90_minor,0),
    'overdue_91_plus_minor',coalesce(overdue_91_plus_minor,0),
    'undated_minor',coalesce(undated_minor,0),
    'outstanding_minor',outstanding_minor,
    'customer_credit_minor',customer_credit_minor,
    'credit_note_minor',credit_note_minor,
    'debit_note_minor',debit_note_minor,
    'refunded_minor',refunded_minor,
    'payment_ledger_difference_minor',payment_ledger_difference_minor,
    'refund_ledger_difference_minor',refund_ledger_difference_minor
  ) order by currency_code,party_name),'[]'::jsonb)
  into v_ar
  from ar_groups;

  with payment_totals as (
    select workspace_id,purchase_bill_id,sum(amount_minor)::bigint ledger_paid_minor
    from global.purchase_bill_payments
    where workspace_id=v_workspace
    group by workspace_id,purchase_bill_id
  ), supplier_credits as (
    select supplier_id,currency_code,
      case when supplier_id is null then supplier_name end as unlinked_supplier_name,
      min(supplier_name) as credit_supplier_name,
      sum(amount_minor)::bigint supplier_credit_minor
    from global.supplier_credit_notes
    where workspace_id=v_workspace and status='issued'
    group by supplier_id,currency_code,case when supplier_id is null then supplier_name end
  ), bill_balances as (
    select b.supplier_id,coalesce(s.name,'Unknown supplier') party_name,b.currency_code,b.due_date,
      greatest(0,coalesce(b.total_minor,0)-b.amount_paid_minor)::bigint outstanding_minor,
      (b.amount_paid_minor-coalesce(p.ledger_paid_minor,0))::bigint payment_ledger_difference_minor
    from global.purchase_bills b
    left join global.suppliers s on s.workspace_id=b.workspace_id and s.id=b.supplier_id
    left join payment_totals p on p.workspace_id=b.workspace_id and p.purchase_bill_id=b.id
    where b.workspace_id=v_workspace
      and lower(coalesce(b.status,'')) not in ('draft','cancelled','canceled','void')
      and coalesce(b.total_minor,0)>0
  ), supplier_groups as (
    select supplier_id,party_name,currency_code,
      sum(outstanding_minor)::bigint outstanding_minor,
      sum(payment_ledger_difference_minor)::bigint payment_ledger_difference_minor,
      sum(outstanding_minor) filter(where due_date is not null and due_date>=p_as_of)::bigint current_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date between 1 and 30)::bigint overdue_1_30_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date between 31 and 60)::bigint overdue_31_60_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date between 61 and 90)::bigint overdue_61_90_minor,
      sum(outstanding_minor) filter(where due_date<p_as_of and p_as_of-due_date>90)::bigint overdue_91_plus_minor,
      sum(outstanding_minor) filter(where due_date is null)::bigint undated_minor
    from bill_balances
    group by supplier_id,party_name,currency_code
  ), payable_groups as (
    select coalesce(b.supplier_id,cr.supplier_id) as supplier_id,
      coalesce(b.party_name,s.name,cr.credit_supplier_name) as party_name,
      coalesce(b.currency_code,cr.currency_code) as currency_code,
      coalesce(b.outstanding_minor,0) as outstanding_minor,
      coalesce(cr.supplier_credit_minor,0) as supplier_credit_minor,
      coalesce(b.payment_ledger_difference_minor,0) as payment_ledger_difference_minor,
      b.current_minor,b.overdue_1_30_minor,b.overdue_31_60_minor,b.overdue_61_90_minor,
      b.overdue_91_plus_minor,b.undated_minor
    from supplier_groups b
    full join supplier_credits cr on cr.supplier_id=b.supplier_id and cr.currency_code=b.currency_code
    left join global.suppliers s on s.workspace_id=v_workspace and s.id=cr.supplier_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'party_id',supplier_id,'party_name',party_name,'currency_code',currency_code,
    'current_minor',coalesce(current_minor,0),
    'overdue_1_30_minor',coalesce(overdue_1_30_minor,0),
    'overdue_31_60_minor',coalesce(overdue_31_60_minor,0),
    'overdue_61_90_minor',coalesce(overdue_61_90_minor,0),
    'overdue_91_plus_minor',coalesce(overdue_91_plus_minor,0),
    'undated_minor',coalesce(undated_minor,0),
    'outstanding_minor',outstanding_minor,
    'supplier_credit_minor',supplier_credit_minor,
    'net_payable_after_credits_minor',greatest(0,outstanding_minor-supplier_credit_minor),
    'credit_surplus_minor',greatest(0,supplier_credit_minor-outstanding_minor),
    'payment_ledger_difference_minor',payment_ledger_difference_minor
  ) order by currency_code,party_name),'[]'::jsonb)
  into v_ap
  from payable_groups;

  return jsonb_build_object(
    'ok',true,'as_of',p_as_of,
    'accounts_receivable',v_ar,
    'accounts_payable',v_ap
  );
end;
$function$
;

revoke all on function public.main_workspace_party_balance_reconciliation(text) from public,anon;
revoke all on function public.main_workspace_party_balance_aging(text,date) from public,anon;
grant execute on function public.main_workspace_party_balance_reconciliation(text) to authenticated,service_role;
grant execute on function public.main_workspace_party_balance_aging(text,date) to authenticated,service_role;
