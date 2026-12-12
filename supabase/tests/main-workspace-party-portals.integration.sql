begin;

do $$
declare
  owner_id uuid := '00000000-0000-4000-8000-000000000986';
  workspace_key text := 'supplier-portal-ci';
  supplier_key uuid;
  token_key text := repeat('a1', 32);
  result jsonb;
begin
  insert into auth.users(id, aud, role, email)
  values(owner_id, 'authenticated', 'authenticated', 'supplier-owner@example.test');
  insert into public.workspace_settings(workspace_id, country_code, locale_code, currency_code, workspace_type, created_by)
  values(workspace_key, 'IN', 'en-IN', 'INR', 'business', owner_id);
  insert into public.suppliers(workspace_id, supplier_name, contact_email, created_by)
  values(workspace_key, 'Test supplier', 'supplier@example.test', owner_id) returning id into supplier_key;
  insert into public.supplier_invitation_tokens(workspace_id, supplier_id, token_hash, expires_at)
  values(workspace_key, supplier_key, token_key, now() - interval '1 second');

  if has_function_privilege('anon', 'public.submit_main_workspace_supplier_profile(text,text,text,text,jsonb,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.submit_main_workspace_supplier_profile(text,text,text,text,jsonb,text)', 'EXECUTE') then
    raise exception 'Supplier submission RPC must require service access';
  end if;

  result := public.submit_main_workspace_supplier_profile(token_key, '', 'IN', null, '{}', '');
  if result->>'reason' is distinct from 'invite_not_active' then raise exception 'Expired invitation accepted: %', result; end if;

  update public.supplier_invitation_tokens set expires_at = now() + interval '1 day', revoked_at = now() where token_hash = token_key;
  result := public.submit_main_workspace_supplier_profile(token_key, '', 'IN', null, '{}', '');
  if result->>'reason' is distinct from 'invite_not_active' then raise exception 'Revoked invitation accepted: %', result; end if;
  update public.supplier_invitation_tokens set revoked_at = null where token_hash = token_key;

  result := public.submit_main_workspace_supplier_profile(token_key, '', 'US', null, '{}', '');
  if result->>'reason' is distinct from 'tax_country_mismatch' then raise exception 'Invalid tax country accepted: %', result; end if;
  result := public.submit_main_workspace_supplier_profile(token_key, '', 'IN', null, '[]', '');
  if result->>'reason' is distinct from 'invalid_supplier_profile' then raise exception 'Invalid address accepted: %', result; end if;

  result := public.submit_main_workspace_supplier_profile(token_key, '1234', 'IN', null, '{"city":"Pune"}', '30 days');
  if result->>'supplier_id' is distinct from supplier_key::text or result->>'ok' is distinct from 'true' then
    raise exception 'Valid supplier submission failed: %', result;
  end if;
  result := public.submit_main_workspace_supplier_profile(token_key, '9999', 'IN', null, '{}', '');
  if result->>'reason' is distinct from 'invite_not_active' then raise exception 'Used invitation accepted: %', result; end if;

  if not exists (select 1 from public.suppliers where id = supplier_key and status = 'submitted'
                  and address->>'city' = 'Pune' and phone = '1234')
     or not exists (select 1 from public.supplier_invitation_tokens where token_hash = token_key and used_at is not null)
     or (select count(*) from public.workspace_audit_events where workspace_id = workspace_key
          and entity_id = supplier_key::text and action = 'supplier.profile_submitted') <> 1 then
    raise exception 'Submission, token consumption and audit must persist once';
  end if;
end $$;

do $$
declare
  workspace_key uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  workspace_owner uuid := '66666666-6666-4666-8666-666666666666';
  customer_user uuid := '00000000-0000-4000-8000-000000000987';
  customer_id uuid;
  access_id uuid;
  other_customer uuid;
  second_customer uuid;
  second_quote uuid;
  other_quote uuid;
  result jsonb;
begin
  insert into auth.users(id, aud, role, email)
  values(customer_user, 'authenticated', 'authenticated', 'portal-customer@example.test');
  insert into global.clients(workspace_id, name, email, created_by)
  values(workspace_key, 'Portal customer', 'portal-customer@example.test', workspace_owner) returning id into customer_id;

  perform set_config('request.jwt.claim.sub', workspace_owner::text, true);
  result := public.global_customer_portal_grant(workspace_key, customer_id, customer_user);
  if result->>'reason' is distinct from 'verified_customer_identity_mismatch' then
    raise exception 'Unverified customer email was accepted: %', result;
  end if;
  update auth.users set email_confirmed_at = now() where id = customer_user;
  result := public.global_customer_portal_grant(workspace_key, customer_id, customer_user);
  if result->>'ok' is distinct from 'true' then raise exception 'Verified customer grant failed: %', result; end if;
  access_id := (result->>'access_id')::uuid;

  perform set_config('request.jwt.claim.sub', customer_user::text, true);
  result := public.global_customer_portal_list(workspace_key);
  if result is distinct from '{"ok":true,"invoices":[],"quotations":[]}'::jsonb then
    raise exception 'Portal returned another customer''s records: %', result;
  end if;
  result := public.global_customer_portal_list('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  if result->>'reason' is distinct from 'customer_access_not_granted' then raise exception 'Portal grant exceeded workspace scope: %', result; end if;

  -- The same verified login can hold two grants. Each card must receive its own
  -- documents, and a quote update must match the quote's actual granted client.
  insert into global.clients(workspace_id,name,email,created_by)
  values(workspace_key,'Second customer record','portal-customer@example.test',workspace_owner) returning id into second_customer;
  insert into global.clients(workspace_id,name,email,created_by)
  values(workspace_key,'Unrelated customer','unrelated@example.test',workspace_owner) returning id into other_customer;
  insert into global.quotations(workspace_id,client_id,quotation_number,status,currency_code,issue_date,created_by)
  values(workspace_key,second_customer,'PORTAL-SECOND','sent','INR',current_date,workspace_owner) returning id into second_quote;
  insert into global.quotations(workspace_id,client_id,quotation_number,status,currency_code,issue_date,created_by)
  values(workspace_key,other_customer,'PORTAL-PRIVATE','sent','INR',current_date,workspace_owner) returning id into other_quote;
  perform set_config('request.jwt.claim.sub', workspace_owner::text, true);
  result := public.global_customer_portal_grant(workspace_key,second_customer,customer_user);
  if result->>'ok' is distinct from 'true' then raise exception 'Second portal grant failed: %',result; end if;
  perform set_config('request.jwt.claim.sub',customer_user::text,true);
  result := public.global_customer_portal_list_all();
  if jsonb_array_length(result->'workspaces')<>2
    or not exists (select 1 from jsonb_array_elements(result->'workspaces') a
      where a->>'client_id'=customer_id::text and a#>'{documents,quotations}'='[]'::jsonb)
    or not exists (select 1 from jsonb_array_elements(result->'workspaces') a
      where a->>'client_id'=second_customer::text and a#>>'{documents,quotations,0,id}'=second_quote::text)
    or result::text like '%PORTAL-PRIVATE%' then
    raise exception 'Portal documents mixed across client grants: %',result;
  end if;
  result := public.global_customer_portal_respond_to_quotation(workspace_key,other_quote,'accept');
  if result->>'ok' is distinct from 'false' then raise exception 'Unrelated response succeeded'; end if;
  result := public.global_customer_portal_respond_to_quotation(workspace_key,second_quote,null);
  if result->>'reason' is distinct from 'invalid_response' then raise exception 'Null response was accepted'; end if;
  result := public.global_customer_portal_respond_to_quotation(workspace_key,second_quote,'accept');
  if result->>'ok' is distinct from 'true' then raise exception 'Authorized response failed: %',result; end if;
  update global.clients set email='changed@example.test' where id=second_customer;
  result := public.global_customer_portal_list_all();
  if jsonb_array_length(result->'workspaces')<>1 then raise exception 'Old email kept access: %',result; end if;

  perform set_config('request.jwt.claim.sub', workspace_owner::text, true);
  result := public.global_customer_portal_revoke(workspace_key, access_id);
  if result->>'ok' is distinct from 'true' then raise exception 'Customer revocation failed: %', result; end if;
  perform set_config('request.jwt.claim.sub', customer_user::text, true);
  result := public.global_customer_portal_list(workspace_key);
  if result->>'reason' is distinct from 'customer_access_not_granted' then raise exception 'Revoked customer grant retained access: %', result; end if;
end $$;


do $$
declare
  workspace_key constant uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  owner_id constant uuid := '66666666-6666-4666-8666-666666666666';
  supplier_user constant uuid := '00000000-0000-4000-8000-000000000988';
  workspace_main constant text := 'test-supplier-documents';
  main_owner constant uuid := '00000000-0000-4000-8000-000000000989';
  shared_doc uuid;
  native_doc uuid;
  native_vendor uuid;
  private_doc uuid;
  vendor uuid;
  other_vendor uuid;
  result jsonb;
begin
  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,aud,role,email) values(supplier_user,'authenticated','authenticated','approved-vendor@example.test'),
    (main_owner,'authenticated','authenticated','doc-owner@example.test');
  perform set_config('session_replication_role','origin',true);
  insert into global.suppliers(workspace_id,name,email,created_by)
  values(workspace_key,'Approved vendor','approved-vendor@example.test',owner_id) returning id into vendor;
  insert into global.suppliers(workspace_id,name,email,created_by)
  values(workspace_key,'Private vendor','private-vendor@example.test',owner_id) returning id into other_vendor;
  insert into global.supplier_onboarding_profiles(workspace_id,supplier_id,legal_name,contact_name,email,status)
  values (workspace_key,vendor,'Approved vendor','Contact','approved-vendor@example.test','approved'),
         (workspace_key,other_vendor,'Private vendor','Contact','private-vendor@example.test','approved');
  insert into global.purchase_orders(workspace_id,supplier_id,supplier_name,supplier_reference,status,currency_code,created_by)
  values (workspace_key,vendor,'Approved vendor','visible-order','ordered','INR',owner_id),
         (workspace_key,vendor,'Approved vendor','hidden-draft','draft','INR',owner_id),
         (workspace_key,other_vendor,'Private vendor','hidden-vendor','ordered','INR',owner_id);
  perform set_config('request.jwt.claim.sub',supplier_user::text,true);
  if public.main_workspace_supplier_portal_orders() is distinct from '[]'::jsonb then raise exception 'Unverified supplier could read orders'; end if;
  update auth.users set email_confirmed_at=now() where id=supplier_user;
  result := public.main_workspace_supplier_portal_orders();
  if jsonb_array_length(result)<>1 or result#>>'{0,supplier_reference}' is distinct from 'visible-order' then
    raise exception 'Supplier order scope failed: %',result;
  end if;
  if has_function_privilege('authenticated','public.main_workspace_set_supplier_document_share(text,uuid,uuid,boolean)','execute')
   or has_function_privilege('authenticated','public.main_workspace_supplier_portal_document_download(uuid,uuid)','execute') then
   raise exception 'Portal supplier has direct access to a privileged function';
  end if;
  perform set_config('request.jwt.claim.sub',main_owner::text,true);
  perform set_config('request.jwt.claim.role','service_role',true);
  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by,legacy_global_workspace_id)
  values(workspace_main,'IN','en-IN','INR',main_owner,workspace_key);
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
  values(workspace_main||main_owner,workspace_main,main_owner,main_owner,'doc-owner@example.test','Doc owner','admin','active');
  insert into public.workspace_documents(workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,created_by,scope_type,scope_id)
  values(workspace_main,workspace_main||'/buy.pdf','buy.pdf','application/pdf',123,repeat('a',64),main_owner,'supplier',vendor::text) returning id into shared_doc;
  insert into public.workspace_documents(workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,created_by,scope_type,scope_id)
  values(workspace_main,workspace_main||'/private.pdf','private.pdf','application/pdf',123,repeat('b',64),main_owner,'supplier',vendor::text) returning id into private_doc;
  if exists(select 1 from public.main_workspace_supplier_portal_document_download(supplier_user,shared_doc)) then
    raise exception 'Unshared document downloaded';
  end if;
  begin
    perform public.main_workspace_set_supplier_document_share(workspace_main,shared_doc,supplier_user,true);
    raise exception 'Supplier was able to share the file';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.main_workspace_set_supplier_document_share('other-main-workspace',shared_doc,main_owner,true);
    raise exception 'Cross-workspace document share succeeded';
  exception when insufficient_privilege then null;
  end;
  perform public.main_workspace_set_supplier_document_share(workspace_main,shared_doc,main_owner,true);
  perform public.main_workspace_set_supplier_document_share(workspace_main,shared_doc,main_owner,true);
  if (select count(*) from public.workspace_audit_events where workspace_id=workspace_main and action='document.supplier_shared')<>1 then
    raise exception 'Idempotent share was audited more than once';
  end if;
  if not exists(select 1 from public.main_workspace_supplier_portal_document_download(supplier_user,shared_doc) d where d.file_name='buy.pdf')
   or exists(select 1 from public.main_workspace_supplier_portal_document_download(main_owner,shared_doc)) then
    raise exception 'Supplier document download recipient isolation failed';
  end if;
  perform set_config('request.jwt.claim.sub',supplier_user::text,true);
  if (select count(*) from public.main_workspace_supplier_portal_documents())<>1
   or exists(select 1 from public.main_workspace_supplier_portal_documents() where id=private_doc) then
    raise exception 'Supplier listing revealed an unshared file';
  end if;
  update public.workspace_documents set malware_scan_status='infected' where id=shared_doc;
  if exists(select 1 from public.main_workspace_supplier_portal_document_download(supplier_user,shared_doc)) then
    raise exception 'Quarantined file could still be signed';
  end if;
  update public.workspace_documents set malware_scan_status='clean' where id=shared_doc;
  perform public.main_workspace_set_supplier_document_share(workspace_main,shared_doc,main_owner,false);
  if exists(select 1 from public.main_workspace_supplier_portal_documents()) then raise exception 'Revoked document still listed'; end if;
  perform public.main_workspace_set_supplier_document_share(workspace_main,shared_doc,main_owner,true);
  update global.supplier_onboarding_profiles set status='rejected' where workspace_id=workspace_key and supplier_id=vendor;
  if exists(select 1 from public.main_workspace_supplier_portal_document_download(supplier_user,shared_doc)) then
    raise exception 'Supplier approval revocation did not block downloads';
  end if;
  insert into public.suppliers(workspace_id,supplier_name,contact_email,status,created_by)
  values(workspace_main,'Native vendor','approved-vendor@example.test','approved',main_owner) returning id into native_vendor;
  insert into public.workspace_documents(workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,created_by,scope_type,scope_id)
  values(workspace_main,workspace_main||'/native.pdf','native.pdf','application/pdf',123,repeat('c',64),main_owner,'supplier',native_vendor::text) returning id into native_doc;
  perform public.main_workspace_set_supplier_document_share(workspace_main,native_doc,main_owner,true);
  if (select count(*) from public.main_workspace_supplier_portal_documents() where id=native_doc)<>1 then
    raise exception 'Main Workspace approved supplier could not receive its document';
  end if;
  update public.suppliers set status='archived' where id=native_vendor;
  if exists(select 1 from public.main_workspace_supplier_portal_document_download(supplier_user,native_doc)) then
    raise exception 'Archived Main Workspace supplier retained download access';
  end if;
  if public.main_workspace_supplier_portal_orders() is distinct from '[]'::jsonb then raise exception 'Revoked supplier could read orders'; end if;
end $$;

rollback;
