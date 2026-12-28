-- Disposable test database only. No production role assignments or customer rows.
begin;
do $$ begin
 if current_database() <> 'plivex_migration_replay' then raise exception 'QA database required'; end if;
end $$;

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

CREATE TABLE IF NOT EXISTS public.billing_addresses (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id text NOT NULL,
  country_code text NOT NULL CHECK (country_code IN ('IN','US','GB','AE','CA','AU','SG')),
  first_line text NOT NULL CHECK (char_length(first_line) BETWEEN 1 AND 200),
  second_line text,
  city text NOT NULL CHECK (char_length(city) BETWEEN 1 AND 120),
  region text,
  postal_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.billing_addresses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own billing address" ON public.billing_addresses;
CREATE POLICY "Users can view their own billing address" ON public.billing_addresses FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own billing address" ON public.billing_addresses;
CREATE POLICY "Users can insert their own billing address" ON public.billing_addresses FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own billing address" ON public.billing_addresses;
CREATE POLICY "Users can update their own billing address" ON public.billing_addresses FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE ON public.billing_addresses TO authenticated;
do $$ begin
 if exists(select 1 from global.platform_roles) then raise exception 'Publisher fixture must start empty'; end if;
 if has_table_privilege('authenticated','global.platform_roles','select') then raise exception 'Private roles exposed'; end if;
end $$;
commit;
