-- Runtime checks against the unified Main Workspace settings and accounting RPC.
-- All identities, amounts and workspaces are synthetic and rolled back.
begin;
do $$
declare
 country record; actor_role public.app_role; member uuid; owner_id uuid; members uuid[];
 roles public.app_role[]:=array['admin','manager','accountant','employee','storekeeper']::public.app_role[];
 w text; outside_workspace constant text:='country-matrix-outside'; outsider uuid:=gen_random_uuid();
 cash_id uuid; revenue_id uuid; result jsonb; protected_count int;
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
   execute 'reset role';
  end loop;
  perform set_config('request.jwt.claim.role','service_role',true);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  select count(*) into protected_count from public.journal_entries j where j.workspace_id=w and j.currency_code=country.currency and j.description='Country role matrix';
  if protected_count<>3 then raise exception 'Unexpected journal effects for %: %',country.code,protected_count; end if;
 end loop;
 if exists(select 1 from public.journal_entries j where j.workspace_id=outside_workspace) then raise exception 'Outside workspace changed'; end if;
end $$;
rollback;
