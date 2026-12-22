-- Isolated fixture for reading existing plan features through a real session.
begin;
do $$ begin
 if current_database() <> 'plivex_migration_replay' then raise exception 'Requires disposable replay'; end if;
end $$;
delete from plivex_billing.allowances where reason='QA contract for 100 employee records' and workspace_id in (
 select p.workspace_id from public.profiles p join auth.users u on p.id=u.id where u.email=:'qa_email' and u.email like 'shop-%@example.test'
);
update public.subscriptions s set tier=:'qa_level',internal_plan_key=:'qa_level',plan_id='qa-'||:'qa_level'
from auth.users u where s.user_id=u.id and s.plan_version=2 and s.plan_id like 'qa-%'
 and u.email=:'qa_email' and u.email like 'shop-%@example.test' and :'qa_level' in ('free','plus','pro','business');
commit;
