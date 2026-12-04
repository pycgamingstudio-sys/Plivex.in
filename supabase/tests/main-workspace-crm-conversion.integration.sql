\set ON_ERROR_STOP on
-- Disposable integration coverage for duplicate-safe CRM lead conversion.
begin;

set role service_role;
select set_config('request.jwt.claim.role','service_role',true);

insert into public.subscriptions(
 user_id,user_email,workspace_id,plan_id,plan_name,tier,status,amount,currency,gateway,
 started_at,expires_at,plan,country_code,locale_code,billing_period,payment_status
) values (
 '66666666-6666-4666-8666-666666666666','global-data-a@example.test',
 'dddddddd-dddd-4ddd-8ddd-dddddddddddd','pro','Pro','pro','active',0,'GBP','payu',
 now()-interval '1 minute',now()+interval '1 year','pro','GB','en-GB','year','success'
);

insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
values('dddddddd-dddd-4ddd-8ddd-dddddddddddd','GB','en-GB','GBP','66666666-6666-4666-8666-666666666666');

insert into public.invite_codes(code,email,role,workspace_id,owner_id,expires_at,created_by)
values
 ('CRM26001','crm-conversion-admin@example.test','admin','dddddddd-dddd-4ddd-8ddd-dddddddddddd','66666666-6666-4666-8666-666666666666',now()+interval '1 day','66666666-6666-4666-8666-666666666666'),
 ('CRM26002','crm-conversion-employee@example.test','employee','dddddddd-dddd-4ddd-8ddd-dddddddddddd','66666666-6666-4666-8666-666666666666',now()+interval '1 day','66666666-6666-4666-8666-666666666666');

reset role;
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
values
 ('88888888-8888-4888-8888-000000000008','crm-conversion-admin@example.test',jsonb_build_object('invite_code','CRM26001','full_name','CRM Conversion Admin'),'{}'::jsonb),
 ('77777777-7777-4777-8777-000000000007','crm-conversion-employee@example.test',jsonb_build_object('invite_code','CRM26002','full_name','CRM Conversion Employee'),'{}'::jsonb);
set role service_role;
select set_config('request.jwt.claim.role','service_role',true);

insert into public.workspace_crm_stages(id,workspace_id,name,position,is_active,is_won,is_lost,created_by)
values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Qualified',3,true,false,false,'88888888-8888-4888-8888-000000000008'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Closed Won',6,true,true,false,'88888888-8888-4888-8888-000000000008'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Closed Lost',7,true,false,true,'88888888-8888-4888-8888-000000000008');

insert into public.clients(id,workspace_id,name,company,email,phone)
values
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Existing Client A','Existing Company A','existing@example.test','+44 7700 900111'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Existing Client B','Existing Company B','other@example.test','+44 7700 900222');

insert into public.leads(id,workspace_id,name,company,email,phone,source,stage,score,value,owner_id,currency_code)
values
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Existing Client Lead','Existing Company A','EXISTING@example.test','+44 7700 900111','website','Qualified',70,120,'88888888-8888-4888-8888-000000000008','GBP'),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc2','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Ambiguous Lead','Possible Company','existing@example.test','+44 7700 900222','Meta','Qualified',40,80,'88888888-8888-4888-8888-000000000008','GBP'),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3','dddddddd-dddd-4ddd-8ddd-dddddddddddd','New Lead','New Company','new@example.test','+44 7700 900333','IndiaMART','Qualified',55,250,'88888888-8888-4888-8888-000000000008','GBP'),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc4','dddddddd-dddd-4ddd-8ddd-dddddddddddd','Lost Lead','Lost Company','lost@example.test','+44 7700 900444','website','Closed Lost',10,0,'88888888-8888-4888-8888-000000000008','GBP');

reset role;
select set_config('request.jwt.claim.sub','88888888-8888-4888-8888-000000000008',true);
select set_config('request.jwt.claim.role','authenticated',true);
set role authenticated;

do $crm_conversion$
declare
  v_workspace text:='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  v_result jsonb;
  v_client uuid;
  v_activity_count integer;
begin
  if (select count(*) from public.main_workspace_find_lead_contact_matches(
      v_workspace,' EXISTING@example.test ','+44 (7700) 900111',null)) <> 2 then
    raise exception 'Normalized contact search did not include leads from both configured sources';
  end if;
  if (select count(*) from public.main_workspace_find_lead_contact_matches(
      v_workspace,null,'+44 (7700) 900111','cccccccc-cccc-4ccc-8ccc-ccccccccccc1')) <> 0 then
    raise exception 'A lead matched itself or another lead with a different number';
  end if;
  if exists (select 1 from public.main_workspace_find_lead_contact_matches(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc','existing@example.test',null,null)) then
    raise exception 'Contact search crossed workspace scope';
  end if;
  v_result:=public.main_workspace_convert_lead_to_client(v_workspace,'cccccccc-cccc-4ccc-8ccc-ccccccccccc1');
  if v_result->>'ok'<>'true' or v_result->>'duplicate'<>'true'
    or v_result->>'linked_existing'<>'true'
    or v_result->>'client_id'<>'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1' then
    raise exception 'Unique existing client was not linked: %',v_result;
  end if;
  if (select count(*) from public.clients where workspace_id=v_workspace and lower(email)='existing@example.test')<>1 then
    raise exception 'Lead conversion created a duplicate client';
  end if;
  if not exists(select 1 from public.leads where id='cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
    and client_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1' and stage='Closed Won' and source='website') then
    raise exception 'Existing-client conversion did not preserve attribution or configured Won stage';
  end if;

  select count(*) into v_activity_count from public.lead_activities
  where workspace_id=v_workspace and lead_id='cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
  v_result:=public.main_workspace_convert_lead_to_client(v_workspace,'cccccccc-cccc-4ccc-8ccc-ccccccccccc1');
  if v_result->>'ok'<>'true' or v_result->>'duplicate'<>'true' then
    raise exception 'Repeated conversion was not idempotent: %',v_result;
  end if;
  if (select count(*) from public.lead_activities where workspace_id=v_workspace and lead_id='cccccccc-cccc-4ccc-8ccc-ccccccccccc1')<>v_activity_count then
    raise exception 'Repeated conversion wrote a duplicate activity';
  end if;

  v_result:=public.main_workspace_convert_lead_to_client(v_workspace,'cccccccc-cccc-4ccc-8ccc-ccccccccccc2');
  if v_result->>'ok'<>'false' or v_result->>'reason'<>'duplicate_client_conflict'
    or (v_result->>'candidate_count')::integer<>2 then
    raise exception 'Ambiguous email/phone client matches were not rejected: %',v_result;
  end if;
  if exists(select 1 from public.leads where id='cccccccc-cccc-4ccc-8ccc-ccccccccccc2' and client_id is not null) then
    raise exception 'Ambiguous lead was linked without manual resolution';
  end if;

  v_result:=public.main_workspace_convert_lead_to_client(v_workspace,'cccccccc-cccc-4ccc-8ccc-ccccccccccc3');
  if v_result->>'ok'<>'true' or v_result->>'duplicate'<>'false'
    or v_result->>'linked_existing'<>'false' or v_result->>'won_stage'<>'Closed Won' then
    raise exception 'New client conversion did not use configured Won stage: %',v_result;
  end if;
  v_client:=(v_result->>'client_id')::uuid;
  v_result:=public.main_workspace_convert_lead_to_client(v_workspace,'cccccccc-cccc-4ccc-8ccc-ccccccccccc3');
  if v_result->>'ok'<>'true' or v_result->>'duplicate'<>'true' or (v_result->>'client_id')::uuid<>v_client then
    raise exception 'New-client conversion retry was not idempotent: %',v_result;
  end if;
  if (select count(*) from public.clients where workspace_id=v_workspace and lower(email)='new@example.test')<>1 then
    raise exception 'New lead retry created a duplicate client';
  end if;

  v_result:=public.main_workspace_convert_lead_to_client(v_workspace,'cccccccc-cccc-4ccc-8ccc-ccccccccccc4');
  if v_result->>'ok'<>'false' or v_result->>'reason'<>'lost_lead_cannot_convert' then
    raise exception 'Configured Lost stage was not protected: %',v_result;
  end if;
end
$crm_conversion$;

reset role;
select set_config('request.jwt.claim.sub','77777777-7777-4777-8777-000000000007',true);
select set_config('request.jwt.claim.role','authenticated',true);
set role authenticated;

do $crm_owner_guard$
declare v_result jsonb;
begin
  v_result:=public.main_workspace_convert_lead_to_client(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd','cccccccc-cccc-4ccc-8ccc-ccccccccccc3'
  );
  if v_result->>'ok'<>'false' or v_result->>'reason'<>'forbidden' then
    raise exception 'Employee converted another owner''s lead: %',v_result;
  end if;
end
$crm_owner_guard$;

reset role;
rollback;
