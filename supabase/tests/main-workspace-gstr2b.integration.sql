\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration coverage for strict GSTR-2B import and manual ITC eligibility.
begin;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
values ('workspace-india-regression','IN','en-IN','INR','11111111-1111-4111-8111-111111111111')
on conflict (workspace_id) do update set country_code='IN',currency_code='INR';
insert into public.business_profile(workspace_id,gstin)
values ('workspace-india-regression','09ABCDE1234F1Z5')
on conflict(workspace_id) do update set gstin=excluded.gstin;
select set_config('request.jwt.claim.role','authenticated',true);

do $$
declare
  v_valid jsonb;
  v_invalid_gstin jsonb;
  v_invalid_date jsonb;
  v_invalid_shape jsonb;
  v_duplicate jsonb;
  v_conflict jsonb;
  v_rows jsonb;
  v_line_id uuid;
  v_import_id uuid;
  v_eligible boolean;
  v_key uuid:='99999999-9999-4999-8999-000000000001';
begin
  v_rows:='[{"supplier_gstin":"27ABCDE1234F1Z5","invoice_number":"INV-001","invoice_date":"2026-04-15","taxable_value":1000,"cgst":90,"sgst":90,"igst":0},{"supplier_gstin":"27ABCDE1234F1Z5","invoice_number":"INV-001","invoice_date":"2026-04-15","taxable_value":1000,"cgst":90,"sgst":90,"igst":0}]'::jsonb;
  v_valid:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','valid.csv',v_rows,v_key
  );
  if coalesce((v_valid->>'ok')::boolean,false) is not true then
    raise exception 'Valid GSTR-2B import failed: %',v_valid;
  end if;
  v_import_id:=(v_valid->>'import_id')::uuid;
  select id into v_line_id from public.workspace_gstr2b_lines
  where import_id=v_import_id and invoice_number='INV-001';
  if v_line_id is null then raise exception 'Valid GSTR-2B line was not persisted'; end if;
  if (v_valid->>'imported_rows')::integer<>1 then raise exception 'Duplicate invoice rows must be counted only once: %',v_valid; end if;
  v_duplicate:=public.main_workspace_import_gstr2b('workspace-india-regression','2026-04-01','2026-04-30','retry.csv',v_rows,v_key);
  if coalesce((v_duplicate->>'duplicate')::boolean,false) is not true then raise exception 'Identical GSTR-2B retry must be idempotent: %',v_duplicate; end if;
  v_conflict:=public.main_workspace_import_gstr2b('workspace-india-regression','2026-04-01','2026-04-30','conflict.csv',jsonb_set(v_rows,'{0,taxable_value}','1001'::jsonb),v_key);
  if v_conflict->>'reason' is distinct from 'idempotency_conflict' then raise exception 'Reused GSTR-2B key with different payload must conflict: %',v_conflict; end if;
  select itc_eligible into v_eligible from public.workspace_gstr2b_lines where id=v_line_id;
  if v_eligible is distinct from false then raise exception 'Imported ITC must default to review-required false'; end if;

  perform public.main_workspace_match_gstr2b_line(
    'workspace-india-regression',v_line_id,null
  );
  select itc_eligible into v_eligible from public.workspace_gstr2b_lines where id=v_line_id;
  if v_eligible is distinct from false then raise exception 'ITC must remain false when review omits explicit eligibility'; end if;

  v_invalid_shape:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','invalid-shape.json',
    '{"not":"an array"}'::jsonb,
    '99999999-9999-4999-8999-000000000004'
  );
  if v_invalid_shape->>'reason' is distinct from 'invalid_gstr2b_import' then
    raise exception 'Non-array GSTR-2B payload must be rejected without SQL error: %',v_invalid_shape;
  end if;

  v_invalid_gstin:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','invalid-gstin.csv',
    '[{"supplier_gstin":"27ABCDE1234F1Z@","invoice_number":"INV-002","invoice_date":"2026-04-15","taxable_value":1000,"cgst":90,"sgst":90,"igst":0}]'::jsonb,
    '99999999-9999-4999-8999-000000000002'
  );
  if v_invalid_gstin->>'reason' is distinct from 'invalid_gstr2b_line' then
    raise exception 'Malformed GSTIN must be rejected: %',v_invalid_gstin;
  end if;
  if exists(select 1 from public.workspace_gstr2b_imports where import_key='99999999-9999-4999-8999-000000000002') then
    raise exception 'Invalid GSTIN import was not rolled back';
  end if;

  v_invalid_date:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','invalid-date.csv',
    '[{"supplier_gstin":"27ABCDE1234F1Z5","invoice_number":"INV-003","invoice_date":"2026-02-30","taxable_value":1000,"cgst":90,"sgst":90,"igst":0}]'::jsonb,
    '99999999-9999-4999-8999-000000000003'
  );
  if v_invalid_date->>'reason' is distinct from 'invalid_gstr2b_line' then
    raise exception 'Impossible invoice date must be rejected: %',v_invalid_date;
  end if;
  if exists(select 1 from public.workspace_gstr2b_imports where import_key='99999999-9999-4999-8999-000000000003') then
    raise exception 'Invalid date import was not rolled back';
  end if;

  v_rows:='[{"supplier_gstin":"27ABCDE1234F1Z5","invoice_number":"PORTAL-PRIOR","invoice_date":"2026-03-31","recipient_gstin":"09ABCDE1234F1Z5","portal_period":"042026","taxable_value":"1000.0000","cgst":"90","sgst":"90","igst":"0"}]'::jsonb;
  v_valid:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','portal.json',v_rows,
    '99999999-9999-4999-8999-000000000005'
  );
  if (v_valid->>'imported_rows')::int is distinct from 1 then
    raise exception 'Portal period must allow a prior invoice date: %',v_valid;
  end if;
  v_duplicate:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','renamed-portal.json',v_rows,
    '99999999-9999-4999-8999-000000000006'
  );
  if v_duplicate->>'import_id' is distinct from v_valid->>'import_id' then
    raise exception 'Re-uploading the same document must preserve original review rows: %',v_duplicate;
  end if;
  v_conflict:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','conflict-portal.json',
    jsonb_set(v_rows,'{0,taxable_value}','1001'::jsonb),
    '99999999-9999-4999-8999-000000000007'
  );
  if v_conflict->>'reason' is distinct from 'gstr2b_invoice_already_imported' then
    raise exception 'Overlapping upload must not create a duplicate ITC line: %',v_conflict;
  end if;
  v_invalid_gstin:=public.main_workspace_import_gstr2b(
    'workspace-india-regression','2026-04-01','2026-04-30','wrong-recipient.json',
    jsonb_set(v_rows,'{0,recipient_gstin}','"29ABCDE1234F1Z5"'::jsonb),
    '99999999-9999-4999-8999-000000000008'
  );
  if v_invalid_gstin->>'reason' is distinct from 'gstr2b_recipient_gstin_mismatch' then
    raise exception 'Portal statement must belong to the workspace GSTIN: %',v_invalid_gstin;
  end if;
end $$;
rollback;
select 'PASS GSTR-2B strict GSTIN/date validation, atomic rollback and explicit ITC eligibility review';
