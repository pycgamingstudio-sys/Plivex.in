begin;
create function public.main_workspace_gstr1_portal_sources(w text,actor uuid,start_date date,end_date date,policy jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare rows jsonb; seller text;
begin
 if not public.main_workspace_user_can_access_scope(w,actor,'workspace','*') or not exists(
  select 1 from public.workspace_members m join public.workspace_settings s using(workspace_id)
  where m.workspace_id=w and m.user_id=actor and m.status='active' and m.role in ('admin','accountant') and s.country_code='IN' and s.currency_code='INR') then
  return jsonb_build_object('ok',false,'reason','accountant_scope_required'); end if;
 if start_date is null or end_date is null or start_date>current_date or end_date>current_date or start_date<>date_trunc('month',start_date)::date
  or end_date<>(start_date+interval '1 month - 1 day')::date or policy->>'verified' is distinct from 'true'
  or length(trim(coalesce(policy->>'source',''))) not between 3 and 500 or coalesce(policy->>'b2clThresholdMinor','') !~ '^[0-9]{1,12}$'
  or (policy->>'from')::date>start_date or (policy->>'to')::date<end_date or policy->>'from' is null or policy->>'to' is null then
  return jsonb_build_object('ok',false,'reason','select_complete_month_and_reviewed_portal_policy'); end if;
 select coalesce(nullif(tax_registration_number,''),gstin) into seller from public.business_profile where workspace_id=w;
 with selected as (
  select i.id,i.id as original_id,i.number,i.issue_date as document_date,i.total,i.currency,null::text as note_type,
   'invoice_issued'::text as journal_type from public.invoices i where i.workspace_id=w and i.issue_date between start_date and end_date
    and not i.is_draft and lower(i.status) not in ('draft','cancelled','canceled','void')
  union all
  select n.id,n.invoice_id,n.note_number,coalesce(j.entry_date,(n.updated_at at time zone 'Asia/Kolkata')::date),n.amount,n.currency_code,
    case n.note_type when 'credit' then 'C' else 'D' end,coalesce(j.source_type,'missing_note_journal')
   from public.credit_debit_notes n left join lateral (
    select j.entry_date,j.source_type from public.journal_entries j where j.workspace_id=w and j.status='posted'
     and j.source_id=n.id::text and j.source_type in ('customer_return','credit_note','debit_note') order by j.created_at limit 1
   ) j on true where n.workspace_id=w and n.status='issued'
   and coalesce(j.entry_date,(n.updated_at at time zone 'Asia/Kolkata')::date) between start_date and end_date
 ), bounded as (select * from selected order by document_date,id limit 1001)
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'number',d.number,'date',d.document_date,'currency',d.currency,'noteType',d.note_type,
  'total',d.total,'original',jsonb_build_object('subtotal',i.subtotal,'total',i.total,'discount',i.discount,'discountType',i.discount_type,
   'taxRate',i.tax_rate,'taxMode',i.tax_mode,'cgst',i.cgst,'sgst',i.sgst,'igst',i.igst,'snapshot',i.invoice_snapshot,'buyerName',i.client_name,
   'items',case when d.note_type is null then coalesce((select jsonb_agg(jsonb_build_object('description',il.description,'quantity',il.quantity,
    'rate',il.rate,'gst_rate',il.gst_rate,'hsn_sac_code',il.hsn_sac_code,'unit_code',il.unit_code) order by il.id) from public.invoice_items il where il.invoice_id=i.id),'[]') end),
  'journalId',j.id,'journalTotal',j.receivable,'journalTax',j.tax) order by d.document_date,d.id),'[]') into rows
 from bounded d join public.invoices i on i.id=d.original_id and i.workspace_id=w
 left join lateral (
  select j.id,abs(sum(l.debit-l.credit) filter(where a.code='1100')) receivable,
   abs(coalesce(sum(l.debit-l.credit) filter(where a.code='2100'),0)) tax
  from public.journal_entries j join public.journal_entry_lines l on l.entry_id=j.id and l.workspace_id=w
   join public.accounting_accounts a on a.workspace_id=w and a.id=l.account_id
  where j.workspace_id=w and j.status='posted' and j.source_type=d.journal_type and j.source_id=d.id::text and j.currency_code=d.currency
  group by j.id having sum(l.debit)=sum(l.credit) order by j.id limit 1
 ) j on true;
 if jsonb_array_length(rows)>1000 then return jsonb_build_object('ok',false,'reason','return_exceeds_1000_documents'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,metadata,correlation_id)
  values(w,actor,'gst.gstr1_portal_source_reviewed','gstr1_workbook',jsonb_build_object('from',start_date,'to',end_date,'policy',policy,'document_count',jsonb_array_length(rows)),gen_random_uuid());
 return jsonb_build_object('ok',true,'gstin',seller,'documents',rows);
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
 return jsonb_build_object('ok',false,'reason','invalid_return_policy_dates');
end $$;
revoke all on function public.main_workspace_gstr1_portal_sources(text,uuid,date,date,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_gstr1_portal_sources(text,uuid,date,date,jsonb) to service_role;
commit;
