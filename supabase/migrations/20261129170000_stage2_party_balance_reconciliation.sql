-- Stage 2: reconcile customer/vendor control balances against immutable payment and credit ledgers.
begin;

create or replace function public.main_workspace_party_balance_reconciliation(p_workspace_id text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare
 v_user uuid:=auth.uid();v_workspace uuid;v_ar jsonb;v_ap jsonb;v_ar_totals jsonb;v_ap_totals jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 begin v_workspace:=p_workspace_id::uuid;
 exception when others then return jsonb_build_object('ok',false,'reason','workspace_not_found'); end;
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
  select coalesce(supplier_id::text,'name:'||lower(supplier_name)) supplier_key,currency_code,
   sum(amount_minor)::bigint supplier_credit_minor
  from global.supplier_credit_notes
  where workspace_id=v_workspace and status='issued'
  group by coalesce(supplier_id::text,'name:'||lower(supplier_name)),currency_code
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'party_id',ap.supplier_id,'party_name',ap.party_name,'currency_code',ap.currency_code,
  'billed_minor',ap.billed_minor,'cached_paid_minor',ap.cached_paid_minor,
  'ledger_paid_minor',ap.ledger_paid_minor,'outstanding_minor',ap.outstanding_minor,
  'supplier_credit_minor',coalesce(cr.supplier_credit_minor,0),
  'net_payable_after_credits_minor',greatest(0,ap.outstanding_minor-coalesce(cr.supplier_credit_minor,0)),
  'credit_surplus_minor',greatest(0,coalesce(cr.supplier_credit_minor,0)-ap.outstanding_minor),
  'ledger_difference_minor',ap.cached_paid_minor-ap.ledger_paid_minor
 ) order by ap.currency_code,ap.party_name),'[]'::jsonb)
 into v_ap from ap
 left join credits cr on cr.supplier_key = case
   when ap.supplier_id is not null then ap.supplier_id::text
   else 'name:'||lower(ap.party_name)
  end
  and cr.currency_code=ap.currency_code;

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
end;$function$;

revoke all on function public.main_workspace_party_balance_reconciliation(text) from public,anon;
grant execute on function public.main_workspace_party_balance_reconciliation(text) to authenticated;
commit;
