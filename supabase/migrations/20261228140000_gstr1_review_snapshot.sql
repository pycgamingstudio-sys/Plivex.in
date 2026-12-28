-- Use the issued document as in gstr1-ledger-source.mjs. Directory edits must not rewrite tax history.
CREATE OR REPLACE FUNCTION public.main_workspace_prepare_gstr1_draft(p_workspace_id text, p_period_start date, p_period_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid();v_country text;v_currency text;v_snapshot jsonb;v_invoice_count integer;v_b2b integer;v_b2c integer;v_output jsonb;v_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden');end if;
 select country_code,currency_code into v_country,v_currency from public.workspace_settings where workspace_id=p_workspace_id;
 if upper(coalesce(v_country,''))<>'IN' then return jsonb_build_object('ok',false,'reason','india_workspace_required');end if;
 if p_period_start is null or p_period_end is null or p_period_end<p_period_start or p_period_end>current_date then return jsonb_build_object('ok',false,'reason','invalid_return_period');end if;
 with docs as(
  select i.id,i.number,i.issue_date,i.client_name,i.client_id,i.currency,i.subtotal,i.cgst,i.sgst,i.igst,i.tax_value,i.total,
   upper(btrim(coalesce(nullif(b.buyer->>'gstin',''),b.buyer->>'tax_registration_number',''))) gstin
  from public.invoices i
  cross join lateral (select coalesce(nullif(i.invoice_snapshot->'client','null'::jsonb),i.invoice_snapshot->'buyer','{}'::jsonb) as buyer) b
  where i.workspace_id=p_workspace_id and i.issue_date between p_period_start and p_period_end and not i.is_draft and lower(i.status) not in ('draft','cancelled','canceled','void')
 ),rows as(
  select jsonb_agg(jsonb_build_object('invoice_number',number,'invoice_date',issue_date,'recipient_name',client_name,'recipient_gstin',nullif(gstin,''),'supply_type',case when gstin ~ '^[0-9A-Z]{15}$' then 'B2B' else 'B2C' end,'invoice_value',total,'taxable_value',subtotal,'cgst',cgst,'sgst',sgst,'igst',igst,'total_tax',tax_value,'currency',currency) order by issue_date,number) data,
  count(*)::int invoice_count,count(*) filter(where gstin ~ '^[0-9A-Z]{15}$')::int b2b_count,count(*) filter(where gstin !~ '^[0-9A-Z]{15}$')::int b2c_count,
  coalesce(sum(cgst),0) cgst,coalesce(sum(sgst),0) sgst,coalesce(sum(igst),0) igst
  from docs
 )
 select coalesce(data,'[]'::jsonb),invoice_count,b2b_count,b2c_count,jsonb_build_object('cgst',cgst,'sgst',sgst,'igst',igst,'total',cgst+sgst+igst)
 into v_snapshot,v_invoice_count,v_b2b,v_b2c,v_output from rows;
 insert into public.workspace_gstr1_drafts(workspace_id,period_start,period_end,invoice_count,b2b_count,b2c_count,output_tax,snapshot,created_by)
 values(p_workspace_id,p_period_start,p_period_end,v_invoice_count,v_b2b,v_b2c,v_output,jsonb_build_object('currency',v_currency,'invoices',v_snapshot),v_user) returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata) values(p_workspace_id,v_user,'gst.gstr1_draft_prepared','gstr1_draft',v_id::text,jsonb_build_object('period_start',p_period_start,'period_end',p_period_end,'invoice_count',v_invoice_count));
 return jsonb_build_object('ok',true,'draft_id',v_id,'invoice_count',v_invoice_count,'b2b_count',v_b2b,'b2c_count',v_b2c,'output_tax',v_output,'snapshot',jsonb_build_object('currency',v_currency,'invoices',v_snapshot));
end; $function$;
