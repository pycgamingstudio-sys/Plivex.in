-- Part 2: preserve statement source metadata and rejected rows for auditable CSV imports.
begin;

alter table public.bank_statement_imports
  add column if not exists source_file_name text,
  add column if not exists source_file_sha256 text,
  add column if not exists source_storage_path text,
  add column if not exists parser_version text,
  add column if not exists accepted_count integer not null default 0,
  add column if not exists duplicate_count integer not null default 0,
  add column if not exists rejected_count integer not null default 0,
  add column if not exists review_required_count integer not null default 0;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='bank_statement_imports_source_sha256_check') then
    alter table public.bank_statement_imports add constraint bank_statement_imports_source_sha256_check
      check(source_file_sha256 is null or source_file_sha256 ~ '^[a-f0-9]{64}$');
  end if;
  if not exists(select 1 from pg_constraint where conname='bank_statement_imports_summary_nonnegative_check') then
    alter table public.bank_statement_imports add constraint bank_statement_imports_summary_nonnegative_check
      check(accepted_count>=0 and duplicate_count>=0 and rejected_count>=0 and review_required_count>=0);
  end if;
end
$constraints$;

create table if not exists public.bank_statement_import_rejections (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  import_id uuid not null references public.bank_statement_imports(id) on delete cascade,
  source_row integer not null check(source_row>0),
  reason text not null check(length(btrim(reason)) between 1 and 1000),
  raw_row jsonb not null,
  disposition text not null default 'pending' check(disposition in ('pending','corrected','ignored')),
  created_at timestamptz not null default now(),
  unique(import_id,source_row)
);
create index if not exists bank_statement_import_rejections_workspace_idx
  on public.bank_statement_import_rejections(workspace_id,import_id,source_row);
alter table public.bank_statement_import_rejections enable row level security;
revoke all on public.bank_statement_import_rejections from public,anon,authenticated;
grant all on public.bank_statement_import_rejections to service_role;
drop policy if exists bank_statement_import_rejections_deny_client on public.bank_statement_import_rejections;
create policy bank_statement_import_rejections_deny_client
  on public.bank_statement_import_rejections for all to anon,authenticated
  using(false) with check(false);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bank-statements','bank-statements',false,5242880,array['text/csv','text/plain','application/vnd.ms-excel'])
on conflict(id) do update set public=false,file_size_limit=5242880,
  allowed_mime_types=array['text/csv','text/plain','application/vnd.ms-excel'];

drop policy if exists bank_statements_workspace_upload on storage.objects;
create policy bank_statements_workspace_upload on storage.objects
for insert to authenticated
with check (
  bucket_id='bank-statements'
  and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'accountant'::app_role])
);
drop policy if exists bank_statements_workspace_read on storage.objects;
create policy bank_statements_workspace_read on storage.objects
for select to authenticated
using (
  bucket_id='bank-statements'
  and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'accountant'::app_role])
);
drop policy if exists bank_statements_workspace_update on storage.objects;
create policy bank_statements_workspace_update on storage.objects
for update to authenticated
using (
  bucket_id='bank-statements'
  and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'accountant'::app_role])
)
with check (
  bucket_id='bank-statements'
  and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role,'accountant'::app_role])
);
drop policy if exists bank_statements_workspace_delete on storage.objects;
create policy bank_statements_workspace_delete on storage.objects
for delete to authenticated
using (
  bucket_id='bank-statements'
  and public.has_ws_role((storage.foldername(name))[1],array['admin'::app_role,'manager'::app_role])
);

create or replace function public.main_workspace_import_bank_statement_with_report(
  p_workspace_id text,p_bank_account_id uuid,p_rows jsonb,p_opening_balance numeric,
  p_closing_balance numeric,p_start date,p_end date,p_idempotency_key uuid,
  p_source_file_name text,p_parser_version text,p_source_file_sha256 text,
  p_source_storage_path text,p_rejected_rows jsonb
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_result jsonb;
  v_import_id uuid;
  v_rejected jsonb;
  v_duplicate_count integer:=0;
  v_rejected_count integer:=0;
  v_review_count integer:=0;
  v_accepted_count integer:=0;
begin
  if auth.uid() is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]
  ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if nullif(btrim(p_source_file_name),'') is null or length(p_source_file_name)>180
     or nullif(btrim(p_parser_version),'') is null or length(p_parser_version)>80
     or p_source_file_sha256 is null or p_source_file_sha256 !~ '^[a-f0-9]{64}
     or split_part(p_source_storage_path,'/',1)<>p_workspace_id
     or split_part(p_source_storage_path,'/',2)<>p_idempotency_key::text
     or p_rejected_rows is null or jsonb_typeof(p_rejected_rows)<>'array'
     or jsonb_array_length(p_rejected_rows)>5000 then
    return jsonb_build_object('ok',false,'reason','invalid_import_source_metadata');
  end if;
  for v_rejected in select value from jsonb_array_elements(p_rejected_rows) loop
    if jsonb_typeof(v_rejected) is distinct from 'object'
       or coalesce(v_rejected->>'sourceRow','') !~ '^[1-9][0-9]*$'
       or length(coalesce(v_rejected->>'reason','')) not between 1 and 1000
       or jsonb_typeof(v_rejected->'rawRow') is distinct from 'object' then
      return jsonb_build_object('ok',false,'reason','invalid_rejected_row');
    end if;
  end loop;

  if not exists (
    select 1 from storage.objects
    where bucket_id='bank-statements' and name=p_source_storage_path
  ) then
    return jsonb_build_object('ok',false,'reason','source_statement_file_missing');
  end if;

  v_result:=public.main_workspace_import_bank_statement(
    p_workspace_id,p_bank_account_id,p_rows,p_opening_balance,p_closing_balance,
    p_start,p_end,p_idempotency_key
  );
  if coalesce((v_result->>'ok')::boolean,false)=false then return v_result; end if;
  v_import_id:=(v_result->>'import_id')::uuid;
  select count(*)::integer into v_accepted_count from jsonb_array_elements(p_rows);
  select count(*)::integer,
         count(*) filter(where reason ilike '%duplicate%')::integer
    into v_rejected_count,v_duplicate_count
  from jsonb_to_recordset(p_rejected_rows) as x("sourceRow" integer,reason text,"rawRow" jsonb);
  v_rejected_count:=v_rejected_count-v_duplicate_count;
  select count(*)::integer into v_review_count
  from jsonb_to_recordset(p_rows) as x(reference text);

  update public.bank_statement_imports
  set source_file_name=left(btrim(p_source_file_name),180),
      source_file_sha256=p_source_file_sha256,
      source_storage_path=p_source_storage_path,
      parser_version=left(btrim(p_parser_version),80),
      accepted_count=v_accepted_count,
      duplicate_count=v_duplicate_count,
      rejected_count=v_rejected_count,
      review_required_count=v_review_count
  where workspace_id=p_workspace_id and id=v_import_id;

  insert into public.bank_statement_import_rejections(workspace_id,import_id,source_row,reason,raw_row)
  select p_workspace_id,v_import_id,x."sourceRow",left(x.reason,1000),x."rawRow"
  from jsonb_to_recordset(p_rejected_rows) as x("sourceRow" integer,reason text,"rawRow" jsonb)
  on conflict(import_id,source_row) do nothing;

  return v_result || jsonb_build_object(
    'accepted_count',v_accepted_count,'duplicate_count',v_duplicate_count,
    'rejected_count',v_rejected_count,'review_required_count',v_review_count
  );
end;
$function$;

revoke all on function public.main_workspace_import_bank_statement_with_report(
  text,uuid,jsonb,numeric,numeric,date,date,uuid,text,text,text,text,jsonb
) from public,anon;
grant execute on function public.main_workspace_import_bank_statement_with_report(
  text,uuid,jsonb,numeric,numeric,date,date,uuid,text,text,text,text,jsonb
) to authenticated;

commit;

     or p_source_storage_path is null or position('..' in p_source_storage_path)>0
     or split_part(p_source_storage_path,'/',1)<>p_workspace_id
     or split_part(p_source_storage_path,'/',2)<>p_idempotency_key::text
     or p_rejected_rows is null or jsonb_typeof(p_rejected_rows)<>'array'
     or jsonb_array_length(p_rejected_rows)>5000 then
    return jsonb_build_object('ok',false,'reason','invalid_import_source_metadata');
  end if;
  for v_rejected in select value from jsonb_array_elements(p_rejected_rows) loop
    if jsonb_typeof(v_rejected) is distinct from 'object'
       or coalesce(v_rejected->>'sourceRow','') !~ '^[1-9][0-9]*$'
       or length(coalesce(v_rejected->>'reason','')) not between 1 and 1000
       or jsonb_typeof(v_rejected->'rawRow') is distinct from 'object' then
      return jsonb_build_object('ok',false,'reason','invalid_rejected_row');
    end if;
  end loop;

  v_result:=public.main_workspace_import_bank_statement(
    p_workspace_id,p_bank_account_id,p_rows,p_opening_balance,p_closing_balance,
    p_start,p_end,p_idempotency_key
  );
  if coalesce((v_result->>'ok')::boolean,false)=false then return v_result; end if;
  v_import_id:=(v_result->>'import_id')::uuid;
  select count(*)::integer into v_accepted_count from jsonb_array_elements(p_rows);
  select count(*)::integer,
         count(*) filter(where reason ilike '%duplicate%')::integer
    into v_rejected_count,v_duplicate_count
  from jsonb_to_recordset(p_rejected_rows) as x("sourceRow" integer,reason text,"rawRow" jsonb);
  v_rejected_count:=v_rejected_count-v_duplicate_count;
  select count(*)::integer into v_review_count
  from jsonb_to_recordset(p_rows) as x(reference text);

  update public.bank_statement_imports
  set source_file_name=left(btrim(p_source_file_name),180),
      source_file_sha256=p_source_file_sha256,
      source_storage_path=p_source_storage_path,
      parser_version=left(btrim(p_parser_version),80),
      accepted_count=v_accepted_count,
      duplicate_count=v_duplicate_count,
      rejected_count=v_rejected_count,
      review_required_count=v_review_count
  where workspace_id=p_workspace_id and id=v_import_id;

  insert into public.bank_statement_import_rejections(workspace_id,import_id,source_row,reason,raw_row)
  select p_workspace_id,v_import_id,x."sourceRow",left(x.reason,1000),x."rawRow"
  from jsonb_to_recordset(p_rejected_rows) as x("sourceRow" integer,reason text,"rawRow" jsonb)
  on conflict(import_id,source_row) do nothing;

  return v_result || jsonb_build_object(
    'accepted_count',v_accepted_count,'duplicate_count',v_duplicate_count,
    'rejected_count',v_rejected_count,'review_required_count',v_review_count
  );
end;
$function$;

revoke all on function public.main_workspace_import_bank_statement_with_report(
  text,uuid,jsonb,numeric,numeric,date,date,uuid,text,text,text,text,jsonb
) from public,anon;
grant execute on function public.main_workspace_import_bank_statement_with_report(
  text,uuid,jsonb,numeric,numeric,date,date,uuid,text,text,text,text,jsonb
) to authenticated;

commit;
