-- Keep prior TDS records intact and distinguish accountant-confirmed filing details.
begin;

alter table public.workspace_tds_entries
  add column credit_date date,
  add column statement_form text check (statement_form in ('24Q','26Q','27Q','138','140','141','144')),
  add column section_reference text check (char_length(section_reference) between 1 and 80);

alter table public.workspace_tds_entries
  drop constraint workspace_tds_entries_section_code_check,
  add constraint workspace_tds_entries_section_code_check
    check (section_code ~ '^19[0-9A-Z]{1,3}$' or section_code in ('392','393(1)','393(2)','393(3)'));

create index workspace_gstr2b_invoice_identity_idx
  on public.workspace_gstr2b_lines(workspace_id,supplier_gstin,upper(invoice_number),invoice_date);

create or replace function public.main_workspace_import_gstr2b(
  p_workspace_id text,p_period_start date,p_period_end date,p_file_name text,p_rows jsonb,p_import_key uuid
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_country text;
  v_recipient text;
  v_portal boolean;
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
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select country_code into v_country
  from public.workspace_settings
  where workspace_id=p_workspace_id;
  if upper(coalesce(v_country,''))<>'IN' then
    return jsonb_build_object('ok',false,'reason','india_workspace_required');
  end if;

  if p_period_start is null or p_period_end is null or p_period_end<p_period_start
    or p_import_key is null or p_rows is null or jsonb_typeof(p_rows)<>'array' then
    return jsonb_build_object('ok',false,'reason','invalid_gstr2b_import');
  end if;
  if jsonb_array_length(p_rows)<1 or jsonb_array_length(p_rows)>5000 then
    return jsonb_build_object('ok',false,'reason','invalid_gstr2b_import');
  end if;

  v_portal := (p_rows->0) ? 'portal_period';
  if v_portal then
    v_recipient := p_rows->0->>'recipient_gstin';
    if v_recipient is null or not exists (
      select 1 from public.business_profile
      where workspace_id=p_workspace_id
        and upper(coalesce(nullif(btrim(gstin),''),btrim(tax_registration_number)))=v_recipient
    ) then
      return jsonb_build_object('ok',false,'reason','gstr2b_recipient_gstin_mismatch');
    end if;
  end if;

  -- JSONB canonicalizes object keys; array order remains significant for retries.
  v_fingerprint:=md5(jsonb_build_object(
    'period_start',p_period_start,'period_end',p_period_end,'rows',p_rows
  )::text);

  perform pg_advisory_xact_lock(hashtextextended('gstr2b:'||p_workspace_id,0));
  select * into v_import
  from public.workspace_gstr2b_imports
  where workspace_id=p_workspace_id and import_key=p_import_key
  for update;

  if found then
    if v_import.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'import_id',v_import.id,'duplicate',true);
  end if;

  select * into v_import from public.workspace_gstr2b_imports
  where workspace_id=p_workspace_id and request_fingerprint=v_fingerprint
  order by created_at,id limit 1;
  if found then
    return jsonb_build_object('ok',true,'import_id',v_import.id,'duplicate',true);
  end if;

  insert into public.workspace_gstr2b_imports(
    workspace_id,period_start,period_end,file_name,import_key,request_fingerprint,created_by
  ) values (
    p_workspace_id,p_period_start,p_period_end,left(coalesce(p_file_name,'GSTR2B'),200),
    p_import_key,v_fingerprint,v_user
  ) returning * into v_import;

  for v_row in select value from jsonb_array_elements(p_rows) as x(value) loop
    if jsonb_typeof(v_row)<>'object' then
      raise exception 'invalid_gstr2b_line';
    end if;
    if (v_row ? 'portal_period') <> v_portal
      or (v_portal and (
        (v_row->>'portal_period') is distinct from to_char(p_period_end,'MMYYYY')
        or (v_row->>'recipient_gstin') is distinct from v_recipient
      )) then
      raise exception 'invalid_gstr2b_line';
    end if;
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
    if (not v_portal and v_date<p_period_start) or v_date>p_period_end
      or v_taxable<0 or v_cgst<0 or v_sgst<0 or v_igst<0 then
      raise exception 'invalid_gstr2b_line';
    end if;

    -- A supplier invoice already imported in this workspace must not create
    -- a second claimable ITC row after a re-download or a format change.
    if exists (
      select 1 from public.workspace_gstr2b_lines l
      where l.workspace_id=p_workspace_id and l.import_id<>v_import.id
        and l.supplier_gstin=v_gstin and upper(l.invoice_number)=upper(v_invoice)
        and l.invoice_date=v_date
    ) then
      raise exception 'gstr2b_invoice_already_imported';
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

  update public.workspace_gstr2b_imports
  set imported_rows=v_count
  where id=v_import.id;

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
    if sqlerrm in ('invalid_gstr2b_line','gstr2b_invoice_already_imported') then
      return jsonb_build_object('ok',false,'reason',sqlerrm);
    end if;
    raise;
end;
$function$;

revoke all on function public.main_workspace_import_gstr2b(text,date,date,text,jsonb,uuid) from public,anon;
grant execute on function public.main_workspace_import_gstr2b(text,date,date,text,jsonb,uuid) to authenticated;

commit;
