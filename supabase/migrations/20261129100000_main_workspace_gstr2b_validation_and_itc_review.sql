-- Tighten GSTR-2B ingestion and require an explicit ITC eligibility review.
begin;

alter table public.workspace_gstr2b_lines
  alter column itc_eligible set default false;
update public.workspace_gstr2b_lines
set itc_eligible=false
where match_status='unmatched' and itc_eligible=true;

create or replace function public.main_workspace_import_gstr2b(
  p_workspace_id text,p_period_start date,p_period_end date,p_file_name text,p_rows jsonb,p_import_key uuid
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_country text;
  v_import public.workspace_gstr2b_imports%rowtype;
  v_row jsonb;
  v_count integer:=0;
  v_inserted integer;
  v_gstin text;
  v_invoice text;
  v_date_text text;
  v_date date;
  v_taxable numeric;
  v_cgst numeric;
  v_sgst numeric;
  v_igst numeric;
  v_fingerprint text;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  select country_code into v_country from public.workspace_settings where workspace_id=p_workspace_id;
  if upper(coalesce(v_country,''))<>'IN' then return jsonb_build_object('ok',false,'reason','india_workspace_required'); end if;
  if p_period_start is null or p_period_end is null or p_period_end<p_period_start
    or p_import_key is null
    or case when jsonb_typeof(p_rows)='array'
      then jsonb_array_length(p_rows)<1 or jsonb_array_length(p_rows)>5000
      else true end then
    return jsonb_build_object('ok',false,'reason','invalid_gstr2b_import');
  end if;

  -- Bind each idempotency key to the normalized period and full row payload.
  begin
    select md5(jsonb_build_object(
      'period_start',p_period_start,'period_end',p_period_end,
      'rows',coalesce(jsonb_agg(jsonb_build_object(
        'supplier_gstin',upper(btrim(x.value->>'supplier_gstin')),
        'invoice_number',btrim(x.value->>'invoice_number'),
        'invoice_date',(x.value->>'invoice_date')::date,
        'taxable_value',coalesce((x.value->>'taxable_value')::numeric,0),
        'cgst',coalesce((x.value->>'cgst')::numeric,0),
        'sgst',coalesce((x.value->>'sgst')::numeric,0),
        'igst',coalesce((x.value->>'igst')::numeric,0)
      ) order by upper(btrim(x.value->>'supplier_gstin')),
        btrim(x.value->>'invoice_number'),(x.value->>'invoice_date')::date,
        coalesce((x.value->>'taxable_value')::numeric,0),
        coalesce((x.value->>'cgst')::numeric,0),
        coalesce((x.value->>'sgst')::numeric,0),
        coalesce((x.value->>'igst')::numeric,0)),'[]'::jsonb)
    )::text) into v_fingerprint
    from jsonb_array_elements(p_rows) x(value);
  exception when others then
    return jsonb_build_object('ok',false,'reason','invalid_gstr2b_line');
  end;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_import_key::text,0));
  select * into v_import from public.workspace_gstr2b_imports
  where workspace_id=p_workspace_id and import_key=p_import_key for update;
  if found then
    if v_import.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'import_id',v_import.id,'duplicate',true);
  end if;

  insert into public.workspace_gstr2b_imports(
    workspace_id,period_start,period_end,file_name,import_key,request_fingerprint,created_by
  ) values (
    p_workspace_id,p_period_start,p_period_end,left(coalesce(p_file_name,'GSTR2B'),200),
    p_import_key,v_fingerprint,v_user
  ) returning * into v_import;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row)<>'object' then raise exception 'invalid_gstr2b_line'; end if;
    v_gstin:=upper(btrim(coalesce(v_row->>'supplier_gstin','')));
    v_invoice:=btrim(coalesce(v_row->>'invoice_number',''));
    v_date_text:=btrim(coalesce(v_row->>'invoice_date',''));
    if v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
      or v_invoice='' or length(v_invoice)>100
      or v_date_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(v_row->>'taxable_value','') !~ '^[0-9]{1,14}([.][0-9]{1,4})?$'
      or coalesce(v_row->>'cgst','0') !~ '^[0-9]{1,14}([.][0-9]{1,4})?$'
      or coalesce(v_row->>'sgst','0') !~ '^[0-9]{1,14}([.][0-9]{1,4})?$'
      or coalesce(v_row->>'igst','0') !~ '^[0-9]{1,14}([.][0-9]{1,4})?$' then
      raise exception 'invalid_gstr2b_line';
    end if;
    v_date:=v_date_text::date;
    v_taxable:=(v_row->>'taxable_value')::numeric;
    v_cgst:=coalesce((v_row->>'cgst')::numeric,0);
    v_sgst:=coalesce((v_row->>'sgst')::numeric,0);
    v_igst:=coalesce((v_row->>'igst')::numeric,0);
    if v_date<p_period_start or v_date>p_period_end
      or v_taxable<0 or v_cgst<0 or v_sgst<0 or v_igst<0 then
      raise exception 'invalid_gstr2b_line';
    end if;
    insert into public.workspace_gstr2b_lines(
      workspace_id,import_id,supplier_gstin,invoice_number,invoice_date,
      taxable_value,cgst,sgst,igst,itc_eligible,match_status
    ) values (
      p_workspace_id,v_import.id,v_gstin,v_invoice,v_date,
      v_taxable,v_cgst,v_sgst,v_igst,false,'unmatched'
    ) on conflict(import_id,supplier_gstin,invoice_number,invoice_date) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;

  update public.workspace_gstr2b_imports set imported_rows=v_count where id=v_import.id;
  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'gst.gstr2b_imported','gstr2b_import',v_import.id::text,
    jsonb_build_object('rows',v_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  return jsonb_build_object('ok',true,'import_id',v_import.id,'imported_rows',v_count);
exception
  when invalid_datetime_format or datetime_field_overflow then
    return jsonb_build_object('ok',false,'reason','invalid_gstr2b_line');
  when others then
    if sqlerrm='invalid_gstr2b_line' then
      return jsonb_build_object('ok',false,'reason','invalid_gstr2b_line');
    end if;
    raise;
end;
$function$;

create or replace function public.main_workspace_match_gstr2b_line(
  p_workspace_id text,p_line_id uuid,p_expense_id uuid,p_itc_eligible boolean default false
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_line public.workspace_gstr2b_lines%rowtype;
  v_expense public.expenses%rowtype;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_itc_eligible is null then return jsonb_build_object('ok',false,'reason','itc_review_required'); end if;
  select * into v_line from public.workspace_gstr2b_lines
  where workspace_id=p_workspace_id and id=p_line_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','gstr2b_line_not_found'); end if;
  if p_expense_id is not null then
    select * into v_expense from public.expenses
    where workspace_id=p_workspace_id and id=p_expense_id;
    if not found or v_expense.currency_code<>'INR'
      or abs(v_expense.amount-(v_line.taxable_value+v_line.total_tax))>0.01 then
      return jsonb_build_object('ok',false,'reason','expense_amount_mismatch');
    end if;
  end if;
  update public.workspace_gstr2b_lines
  set matched_expense_id=p_expense_id,
      match_status=case when p_expense_id is null then 'review' else 'matched' end,
      itc_eligible=p_itc_eligible
  where id=p_line_id and workspace_id=p_workspace_id;
  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'gst.gstr2b_line_reviewed','gstr2b_line',p_line_id::text,
    jsonb_build_object('expense_id',p_expense_id,'itc_eligible',p_itc_eligible)
  );
  return jsonb_build_object('ok',true);
end;
$function$;

revoke all on function public.main_workspace_import_gstr2b(text,date,date,text,jsonb,uuid) from public,anon;
revoke all on function public.main_workspace_match_gstr2b_line(text,uuid,uuid,boolean) from public,anon;
grant execute on function public.main_workspace_import_gstr2b(text,date,date,text,jsonb,uuid) to authenticated;
grant execute on function public.main_workspace_match_gstr2b_line(text,uuid,uuid,boolean) to authenticated;

commit;
 then
      raise exception 'invalid_gstr2b_line';
    end if;
    v_date:=v_date_text::date;
    v_taxable:=(v_row->>'taxable_value')::numeric;
    v_cgst:=coalesce((v_row->>'cgst')::numeric,0);
    v_sgst:=coalesce((v_row->>'sgst')::numeric,0);
    v_igst:=coalesce((v_row->>'igst')::numeric,0);
    if v_date<p_period_start or v_date>p_period_end
      or v_taxable<0 or v_cgst<0 or v_sgst<0 or v_igst<0 then
      raise exception 'invalid_gstr2b_line';
    end if;
    insert into public.workspace_gstr2b_lines(
      workspace_id,import_id,supplier_gstin,invoice_number,invoice_date,
      taxable_value,cgst,sgst,igst,itc_eligible,match_status
    ) values (
      p_workspace_id,v_import.id,v_gstin,v_invoice,v_date,
      v_taxable,v_cgst,v_sgst,v_igst,false,'unmatched'
    ) on conflict(import_id,supplier_gstin,invoice_number,invoice_date) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;

  update public.workspace_gstr2b_imports set imported_rows=v_count where id=v_import.id;
  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'gst.gstr2b_imported','gstr2b_import',v_import.id::text,
    jsonb_build_object('rows',v_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  return jsonb_build_object('ok',true,'import_id',v_import.id,'imported_rows',v_count);
exception
  when sqlstate '22007' or sqlstate '22008' then
    return jsonb_build_object('ok',false,'reason','invalid_gstr2b_line');
  when others then
    if sqlerrm='invalid_gstr2b_line' then
      return jsonb_build_object('ok',false,'reason','invalid_gstr2b_line');
    end if;
    raise;
end;
$function$;

create or replace function public.main_workspace_match_gstr2b_line(
  p_workspace_id text,p_line_id uuid,p_expense_id uuid,p_itc_eligible boolean default false
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_line public.workspace_gstr2b_lines%rowtype;
  v_expense public.expenses%rowtype;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_itc_eligible is null then return jsonb_build_object('ok',false,'reason','itc_review_required'); end if;
  select * into v_line from public.workspace_gstr2b_lines
  where workspace_id=p_workspace_id and id=p_line_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','gstr2b_line_not_found'); end if;
  if p_expense_id is not null then
    select * into v_expense from public.expenses
    where workspace_id=p_workspace_id and id=p_expense_id;
    if not found or v_expense.currency_code<>'INR'
      or abs(v_expense.amount-(v_line.taxable_value+v_line.total_tax))>0.01 then
      return jsonb_build_object('ok',false,'reason','expense_amount_mismatch');
    end if;
  end if;
  update public.workspace_gstr2b_lines
  set matched_expense_id=p_expense_id,
      match_status=case when p_expense_id is null then 'review' else 'matched' end,
      itc_eligible=p_itc_eligible
  where id=p_line_id and workspace_id=p_workspace_id;
  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    p_workspace_id,v_user,'gst.gstr2b_line_reviewed','gstr2b_line',p_line_id::text,
    jsonb_build_object('expense_id',p_expense_id,'itc_eligible',p_itc_eligible)
  );
  return jsonb_build_object('ok',true);
end;
$function$;

revoke all on function public.main_workspace_import_gstr2b(text,date,date,text,jsonb,uuid) from public,anon;
revoke all on function public.main_workspace_match_gstr2b_line(text,uuid,uuid,boolean) from public,anon;
grant execute on function public.main_workspace_import_gstr2b(text,date,date,text,jsonb,uuid) to authenticated;
grant execute on function public.main_workspace_match_gstr2b_line(text,uuid,uuid,boolean) to authenticated;

commit;
