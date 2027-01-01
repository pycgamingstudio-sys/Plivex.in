-- Run as postgres in a disposable migrated database. All fixtures roll back.
begin isolation level repeatable read;
do $safe$ begin if exists(select 1 from public.recurring_invoice_schedules where status='active' and next_run_on<=current_date) then raise exception 'live schedules due, skipping';end if;end $safe$;
set local lock_timeout='1s';
set local statement_timeout='18s';
create function pg_temp.recurring_draft_qa(country text,cur text,loc text) returns jsonb language plpgsql as $qa$
declare
  u uuid := gen_random_uuid();
  w text := 'WS-' || upper(u::text);
  product uuid;
  k uuid := gen_random_uuid();
  x jsonb;
  portal jsonb;
  items jsonb;
  stage text := 'fixture';
  result jsonb;
begin
begin
insert into auth.users(id,email,raw_user_meta_data) values(u,'qa-'||u||'@example.invalid','{}');
insert into public.workspace_settings(workspace_id,country_code,currency_code,locale_code,created_by,workspace_type,onboarding_version) values(w,country,cur,loc,u,'business',1);
perform set_config('request.jwt.claim.sub',u::text,true);
perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
stage:='approval';
x:=public.main_workspace_list_automation_lead_proposals(w);
if not (x @> '{"ok":true,"proposals":[]}' and x->'proposals'='[]'::jsonb) then raise exception '%',x;end if;
stage:='invoice';
insert into public.business_profile(workspace_id,name,address) values(w,'QA','QA address') on conflict(workspace_id) do update set name='QA',address='QA address';
items:='[{"description":"QA item","quantity":1,"rate":25,"gst_rate":0}]';
portal:=jsonb_build_object('client_name','QA customer','currency',cur,'invoice_snapshot',jsonb_build_object('globalTax',jsonb_build_object('countryCode',country,'taxMode','no_tax','noTaxConfirmed',true)));
if country='IN' then select id into product from public.save_invoice(portal,items); else x:=public.save_and_issue_commercial_invoice(portal,items,gen_random_uuid());
product:=(x->'invoice'->>'id')::uuid; end if;
stage:='schedule';
x:=public.main_workspace_create_recurring_invoice_schedule(w,product,'monthly',1,current_date,null,k,12);
if x->>'ok' is distinct from 'true' then raise exception '%',x;end if;
x:=public.main_workspace_create_recurring_invoice_schedule(w,product,'monthly',1,current_date,null,k,12);
if x->>'duplicate' is distinct from 'true' then raise exception 'duplicate %',x;end if;
x:=public.main_workspace_create_recurring_invoice_schedule(w,product,'monthly',1,current_date,null,k,11);
if x->>'reason' is distinct from 'idempotency_conflict' then raise exception 'conflict %',x;end if;
if (select count(*) from public.recurring_invoice_schedules where workspace_id=w and total_cycles=12)<>1 then raise exception 'schedule mismatch';end if;
stage:='draft';
perform set_config('request.jwt.claim.sub','',true);
perform set_config('request.jwt.claims','{}',true);
begin
  insert into public.invoices(workspace_id,number,status,is_draft,currency,created_by)
  values(w,'QA-unrelated','Draft',true,cur,u);
  raise exception 'unexpected unrelated draft';
exception when insufficient_privilege then
  if sqlerrm <> 'WORKSPACE_REQUIRED' then raise;end if;
end;
if public.main_workspace_generate_recurring_invoice_drafts()<>1 then raise exception 'no draft';end if;
if public.main_workspace_generate_recurring_invoice_drafts()<>0 then raise exception 'second draft';end if;
if (select count(*) from public.invoices i join public.invoice_items it on i.id=it.invoice_id where i.workspace_id=w and i.status='Draft' and i.is_draft and i.currency=cur and i.client_id is not distinct from (select client_id from public.invoices where id=product) and i.total=25 and it.quantity=1 and it.rate=25 and not i.stock_applied)<>1 then raise exception 'draft data mismatch';end if;
if not exists(select from public.recurring_invoice_schedules where workspace_id=w and cycles_completed=1 and next_run_on=(current_date+interval '1 month')::date) then raise exception 'date';end if;
result:=jsonb_build_object('pass',country);
raise exception sqlstate 'ZX001';
exception when sqlstate 'ZX001' then return result;
when others then raise exception 'Recurring test failed for % at %: %',country,stage,sqlerrm;
end;
end $qa$;
select pg_temp.recurring_draft_qa(c,m,l) as result from (values ('GB','GBP','en-GB'),('IN','INR','en-IN'),('US','USD','en-US'),('AE','AED','en-AE'),('CA','CAD','en-CA'),('AU','AUD','en-AU'),('SG','SGD','en-SG')) as a(c,m,l);
rollback;