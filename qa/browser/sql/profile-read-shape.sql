-- Test database only. Match the nullable text column used by the team screen.
do $$
begin
  if current_database() <> 'plivex_migration_replay' then
    raise exception 'Disposable database required';
  end if;
  alter table public.profiles add column if not exists billing_country_code text;
end $$;
