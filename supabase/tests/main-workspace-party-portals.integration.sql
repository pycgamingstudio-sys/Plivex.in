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

  perform set_config('request.jwt.claim.sub', workspace_owner::text, true);
  result := public.global_customer_portal_revoke(workspace_key, access_id);
  if result->>'ok' is distinct from 'true' then raise exception 'Customer revocation failed: %', result; end if;
  perform set_config('request.jwt.claim.sub', customer_user::text, true);
  result := public.global_customer_portal_list(workspace_key);
  if result->>'reason' is distinct from 'customer_access_not_granted' then raise exception 'Revoked customer grant retained access: %', result; end if;
end $$;

rollback;
