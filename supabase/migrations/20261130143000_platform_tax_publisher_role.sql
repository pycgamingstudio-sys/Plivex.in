-- Restrict global tax publication to explicitly provisioned platform reviewers.
begin;
create table if not exists global.platform_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('tax_rule_publisher')),
  is_active boolean not null default true,
  granted_by text not null default 'system_migration',
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
alter table global.platform_roles enable row level security;
revoke all on global.platform_roles from public, anon, authenticated;
grant select, insert, update, delete on global.platform_roles to service_role;

-- Explicitly provision the account the Plivex founder identified in this session.
insert into global.platform_roles(user_id, role, is_active, granted_by)
values ('db73918f-e527-4f1f-9674-a935861494f3'::uuid, 'tax_rule_publisher', true, 'founder-confirmed-email:pycgamingstudio@gmail.com')
on conflict (user_id, role) do update set is_active=true, granted_by=excluded.granted_by;

comment on table global.platform_roles is 'Platform-level roles; intentionally inaccessible to tenant users.';
commit;