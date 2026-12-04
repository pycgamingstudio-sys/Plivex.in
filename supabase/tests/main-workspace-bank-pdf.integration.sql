\set ON_ERROR_STOP on
begin;

select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
values ('workspace-india-regression','IN','en-IN','INR','11111111-1111-4111-8111-111111111111')
on conflict(workspace_id) do nothing;

insert into public.accounting_accounts(
 id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active
) values (
 'f1930000-0000-4000-8000-000000000001','workspace-india-regression',gen_random_uuid(),
 '1997','Bank PDF fixture','asset','debit',true
);
insert into public.workspace_bank_accounts(
 id,workspace_id,bank_name,account_name,account_last4,currency_code,chart_account_id,created_by
) values (
 'f1930000-0000-4000-8000-000000000002','workspace-india-regression','Fixture Bank','Fixture account','1024','INR',
 'f1930000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111'
);
insert into storage.objects(bucket_id,name,metadata)
values ('bank-statements','workspace-india-regression/f1930000-0000-4000-8000-000000000003/import.pdf','{"mimetype":"application/pdf"}');

do $$
begin
 if not exists(
  select 1 from storage.buckets
  where id='bank-statements' and not public and 'application/pdf'=any(allowed_mime_types)
 ) then raise exception 'PDF bank evidence must be in a private bucket'; end if;
end $$;

select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;

do $$
declare
  wk text:='workspace-india-regression';
  bank_id uuid:='f1930000-0000-4000-8000-000000000002';
  import_key uuid:='f1930000-0000-4000-8000-000000000003';
  object_path text:=wk||'/'||import_key::text||'/import.pdf';
  parsed jsonb:=jsonb_build_array(jsonb_build_object(
   'date',current_date,'direction','credit','amount',25.50,'description','Fixture receipt',
   'sourceRow',2,'rawRow',jsonb_build_object('pdfpage','1')
  ));
  result jsonb;
begin
  begin
    perform public.main_workspace_import_bank_statement_with_report(
      wk,bank_id,parsed,100,120,current_date,current_date,import_key,
      'import.pdf','plivex-pdf-v1-dmy',repeat('a',64),object_path,'[]'
    );
    raise exception 'An unbalanced PDF should be rejected';
  exception when invalid_parameter_value then
    if sqlerrm<>'pdf_statement_balance_mismatch' then raise; end if;
  end;

  result:=public.main_workspace_import_bank_statement_with_report(
    wk,bank_id,parsed,100,125.50,current_date,current_date,import_key,
    'import.pdf','plivex-pdf-v1-dmy',repeat('a',64),object_path,'[]'
  );
  if (result->>'ok')::boolean is distinct from true
    or (result->>'accepted_count')::int is distinct from 1 then
    raise exception 'Balanced PDF import should succeed after rollback: %',result;
  end if;

  result:=public.main_workspace_import_bank_statement_with_report(
    wk,bank_id,parsed,100,125.50,current_date,current_date,import_key,
    'import.pdf','plivex-pdf-v1-dmy',repeat('b',64),object_path,'[]'
  );
  if result->>'reason' is distinct from 'statement_source_conflict' then
    raise exception 'Replacing a committed source should be rejected: %',result;
  end if;
end $$;

rollback;
select 'PASS private PDF evidence, balanced import and immutable source digest';
