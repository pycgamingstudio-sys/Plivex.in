-- Runtime checks against the unified Main Workspace settings and accounting RPC.
-- All identities, amounts and workspaces are synthetic and rolled back.
begin;
do $$
declare
 country record; actor_role public.app_role; member uuid; owner_id uuid; members uuid[];
 roles public.app_role[]:=array['admin','manager','accountant','employee','storekeeper']::public.app_role[];
 w text; outside_workspace constant text:='country-matrix-outside'; outsider uuid:=gen_random_uuid();
 cash_id uuid; revenue_id uuid; result jsonb; protected_count int;
 invoice_id_test uuid; receipt_id uuid; receipt_key uuid;
begin
 perform set_config('session_replication_role','replica',true);
 insert into auth.users(id,email) values(outsider,'country-matrix-outside@example.test');
 perform set_config('session_replication_role','origin',true);
 perform set_config('request.jwt.claim.role','service_role',true);
 insert into public.profiles(id,email,full_name,role,workspace_id) values(outsider,'country-matrix-outside@example.test','Other owner','admin',outside_workspace);
 insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
 values(outside_workspace,'IN','en-IN','INR',outsider);
 insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values(outside_workspace,outside_workspace,outsider,outsider,'country-matrix-outside@example.test','Other owner','admin','active');
 for country in select * from (values ('IN','en-IN','INR'),('US','en-US','USD'),('GB','en-GB','GBP'),('AE','en-AE','AED'),
  ('CA','en-CA','CAD'),('AU','en-AU','AUD'),('SG','en-SG','SGD')) as v(code,locale,currency)
 loop
  w:='country-role-'||country.code;
  owner_id:=gen_random_uuid(); members:=array[owner_id];
  for i in 2..5 loop members:=array_append(members,gen_random_uuid()); end loop;
  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,email) select id,id::text||'@example.test' from unnest(members) as id;
  perform set_config('session_replication_role','origin',true);
  insert into public.profiles(id,email,full_name,role,workspace_id)
   select members[i],members[i]::text||'@example.test','Matrix member '||i,roles[i],w from generate_subscripts(members,1) as i;
  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
   values(w,country.code,country.locale,country.currency,owner_id);
  insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
   values(owner_id,owner_id::text||'@example.test',w,'pro','pro','active',now()-interval '1 day',now()+interval '1 year');
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
   select w||members[i],w,members[i],owner_id,members[i]::text||'@example.test','Matrix member '||i,roles[i],'active'
   from generate_subscripts(members,1) as i;
  select id into strict cash_id from public.accounting_accounts where workspace_id=w and code='1010';
  select id into strict revenue_id from public.accounting_accounts where workspace_id=w and code='4000';
  if country.code='IN' then
    insert into public.invoices(workspace_id,number,created_by,is_draft,subtotal,tax_value,total,currency,issue_date)
    values(w,'MATRIX-'||country.code,owner_id,false,100,0,100,country.currency,current_date) returning id into invoice_id_test;
  else
    insert into public.business_profile(workspace_id,name,address) values(w,'Matrix Seller','1 Test Street');
    perform set_config('request.jwt.claim.sub',owner_id::text,true);
    perform set_config('request.jwt.claim.role','authenticated',true);
    execute 'set local role authenticated';
    result:=public.save_and_issue_commercial_invoice(
      jsonb_build_object('client_name','Matrix Buyer','business_name','Matrix Seller','issue_date',current_date,
       'due_date',current_date+30,'currency',country.currency,'discount_type','percent','discount',0,
       'invoice_snapshot',jsonb_build_object('globalTax',jsonb_build_object('countryCode',country.code,
        'taxMode','no_tax','noTaxConfirmed',true))),
      '[{"description":"Test service","quantity":2,"rate":50,"gst_rate":0}]'::jsonb,gen_random_uuid(),null);
    execute 'reset role';
    invoice_id_test:=(result->'invoice'->>'id')::uuid;
    if invoice_id_test is null or result->>'issued' is distinct from 'true' then
      raise exception 'Commercial issuance failed for %',country.code;
    end if;
  end if;
  for i in 1..5 loop
   member:=members[i]; actor_role:=roles[i];
   perform set_config('request.jwt.claim.role','authenticated',true);
   perform set_config('request.jwt.claim.sub',member::text,true);
   execute 'set local role authenticated';
   if not exists(select 1 from public.workspace_settings s where s.workspace_id=w and s.country_code=country.code and s.currency_code=country.currency)
    or exists(select 1 from public.workspace_settings s where s.workspace_id=outside_workspace) then
    raise exception 'Settings RLS regression for % / %',country.code,actor_role; end if;
   result:=public.main_workspace_create_journal_entry(w,date '2026-11-23','Country role matrix',country.currency,
    jsonb_build_array(jsonb_build_object('account_id',cash_id,'debit',150),jsonb_build_object('account_id',revenue_id,'credit',150)),gen_random_uuid());
   if (result->>'ok'='true') is distinct from (actor_role in ('admin','manager','accountant')) then
    raise exception 'Accounting permission regression for % / %: %',country.code,actor_role,result; end if;
   result:=public.main_workspace_create_journal_entry(outside_workspace,date '2026-11-23','Outside workspace attempt','INR',
    jsonb_build_array(jsonb_build_object('account_id',cash_id,'debit',150),jsonb_build_object('account_id',revenue_id,'credit',150)),gen_random_uuid());
   if result->>'ok' is distinct from 'false' or result->>'reason' is distinct from 'forbidden' then
    raise exception 'Foreign accounting write for % / %: %',country.code,actor_role,result; end if;
   -- Every identity attempts a foreign write as well as the permitted local actions.
   result:=public.main_workspace_record_invoice_payment(outside_workspace,invoice_id_test,10,country.currency,country.code,
    current_date,'cash','','',gen_random_uuid());
   if result->>'reason' is distinct from 'forbidden' then
    raise exception 'Foreign payment not denied for % / %: %',country.code,actor_role,result; end if;

   receipt_key:=gen_random_uuid();
   result:=public.main_workspace_record_invoice_payment(w,invoice_id_test,10,country.currency,country.code,
    current_date,'cash','','',receipt_key);
   if actor_role in ('admin','manager','accountant') then
    if result->>'ok' is distinct from 'true' or result#>>'{payment,country_code}' is distinct from country.code
     or result#>>'{payment,currency_code}' is distinct from country.currency then
     raise exception 'Receipt mismatch for % / %: %',country.code,actor_role,result; end if;
    receipt_id:=(result#>>'{payment,id}')::uuid;
    result:=public.main_workspace_record_invoice_payment(w,invoice_id_test,10,country.currency,country.code,
     current_date,'cash','','',receipt_key);
    if result->>'duplicate' is distinct from 'true' or (result#>>'{payment,id}')::uuid is distinct from receipt_id then
     raise exception 'Payment retry mismatch for % / %: %',country.code,actor_role,result; end if;
   elsif result->>'reason' is distinct from 'forbidden' then
    raise exception 'Unexpected payment access for % / %: %',country.code,actor_role,result;
   end if;

   result:=public.main_workspace_reverse_invoice_payment(w,receipt_id,2,current_date,'Test correction','',gen_random_uuid());
   if actor_role in ('admin','accountant') then
    if result->>'ok' is distinct from 'true' then raise exception 'Reversal failed: %',result; end if;
   elsif result->>'reason' is distinct from 'forbidden' then
    raise exception 'Unexpected reversal access for % / %: %',country.code,actor_role,result;
   end if;
   execute 'reset role';
  end loop;
  perform set_config('request.jwt.claim.role','service_role',true);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if (select count(*) from public.main_workspace_invoice_payments where invoice_id=invoice_id_test)<>3
   or (select count(*) from public.main_workspace_invoice_payment_reversals where invoice_id=invoice_id_test)<>2 then
   raise exception 'Unexpected ledger effects in %',country.code;
  end if;
  result:=public.main_workspace_record_invoice_payment(w,invoice_id_test,74,country.currency,country.code,
   current_date,'cash','','',gen_random_uuid());
  if result->>'invoice_status' is distinct from 'Paid' or (result->>'outstanding_amount')::numeric is distinct from 0 then
   raise exception 'Settlement after reversals failed for %: %',country.code,result; end if;
  select count(*) into protected_count from public.journal_entries j where j.workspace_id=w and j.currency_code=country.currency and j.description='Country role matrix';
  if protected_count<>3 then raise exception 'Unexpected journal effects for %: %',country.code,protected_count; end if;
 end loop;
 if exists(select 1 from public.journal_entries j where j.workspace_id=outside_workspace) then raise exception 'Outside workspace changed'; end if;
end $$;
rollback;
