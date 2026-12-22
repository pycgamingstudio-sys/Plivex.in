-- Disposable entitlement fixture only. All HR records still use real browser forms.
begin;
do $$ begin
 if current_database() <> 'plivex_migration_replay' then raise exception 'QA database required'; end if;
end $$;
select plivex_billing.release_plans(true);
insert into public.subscriptions(user_id,workspace_id,plan_id,tier,status,started_at,expires_at,internal_plan_key,plan_version)
 select u.id,p.workspace_id,'qa-enterprise','enterprise','active',now()-interval '1 hour',now()+interval '30 days','enterprise',2
 from auth.users u join public.profiles p on p.id=u.id
 where u.email=:'qa_email' and u.email like 'shop-%@example.test';
-- Enterprise employee capacity is contractual. Give the test company exactly 100 seats.
insert into plivex_billing.allowances(workspace_id,resource,max_count,reason)
 select p.workspace_id,'employees',100,'QA contract for 100 employee records'
 from auth.users u join public.profiles p on p.id=u.id
 where u.email=:'qa_email' and u.email like 'shop-%@example.test';
commit;
