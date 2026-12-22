-- Disposable entitlement fixture only. All HR records still use real browser forms.
begin;
do $$ begin
 if current_database() <> 'plivex_migration_replay' then raise exception 'QA database required'; end if;
end $$;
insert into public.subscriptions(user_id,workspace_id,plan_id,tier,status,started_at,expires_at)
 select u.id,p.workspace_id,'qa-enterprise','enterprise','active',now()-interval '1 hour',now()+interval '30 days'
 from auth.users u join public.profiles p on p.id=u.id
 where u.email=:'qa_email' and u.email like 'shop-%@example.test';
commit;
