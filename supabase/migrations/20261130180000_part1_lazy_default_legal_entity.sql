-- Ensure every newly provisioned Main Workspace receives a default legal entity,
-- including workspaces created after the historical backfill migration.
begin;

create or replace function global.ensure_default_legal_entity(p_workspace_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,global
as $$
declare
 v_workspace global.workspaces%rowtype;
 v_profile global.business_profiles%rowtype;
 v_entity global.legal_entities%rowtype;
 v_country text;
 v_currency text;
 v_legal_name text;
 v_jurisdiction text;
 v_has_history boolean;
begin
 if p_workspace_id is null then raise exception 'workspace_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':legal-entities',0));
 select * into v_workspace from global.workspaces where id=p_workspace_id;
 if not found then raise exception 'workspace_not_found'; end if;
 select * into v_profile from global.business_profiles where workspace_id=p_workspace_id;
 v_country:=coalesce(v_profile.country_code,v_workspace.country_code);
 v_currency:=coalesce(v_profile.currency_code,v_workspace.currency_code);
 v_legal_name:=coalesce(nullif(btrim(v_profile.legal_name),''),v_workspace.name);
 v_jurisdiction:=coalesce(nullif(btrim(v_profile.tax_jurisdiction_code),''),v_country);
 if v_country not in ('IN','US','GB','AE','CA','AU','SG') or v_currency !~ '^[A-Z]{3}$' then
  raise exception 'unsupported_legal_entity_context';
 end if;
 select * into v_entity from global.legal_entities
  where workspace_id=p_workspace_id and is_default and status='active' limit 1 for update;
 if found then
  select exists(select 1 from global.invoices where workspace_id=p_workspace_id)
   or exists(select 1 from global.quotations where workspace_id=p_workspace_id)
   or exists(select 1 from global.purchase_bills where workspace_id=p_workspace_id)
   or exists(select 1 from global.purchase_orders where workspace_id=p_workspace_id)
   or exists(select 1 from global.journal_entries where workspace_id=p_workspace_id)
   or exists(select 1 from global.expenses where workspace_id=p_workspace_id)
   into v_has_history;
  if not v_has_history then
   update global.legal_entities set legal_name=v_legal_name,country_code=v_country,
    registration_number=nullif(btrim(v_profile.tax_registration_number),''),
    base_currency_code=v_currency,default_tax_jurisdiction_id=v_jurisdiction,updated_at=now()
   where workspace_id=p_workspace_id and id=v_entity.id returning * into v_entity;
  end if;
  return v_entity.id;
 end if;
 insert into global.legal_entities(workspace_id,legal_name,country_code,registration_number,
  base_currency_code,default_tax_jurisdiction_id,created_by,is_default)
 values(p_workspace_id,v_legal_name,v_country,nullif(btrim(v_profile.tax_registration_number),''),
  v_currency,v_jurisdiction,v_workspace.created_by,true)
 returning id into v_entity.id;
 return v_entity.id;
end;
$$;

create or replace function global.provision_workspace_default_legal_entity()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
begin
 perform global.ensure_default_legal_entity(new.id);
 return new;
end;
$$;
drop trigger if exists global_workspace_default_legal_entity_provision on global.workspaces;
create trigger global_workspace_default_legal_entity_provision after insert on global.workspaces
for each row execute function global.provision_workspace_default_legal_entity();

create or replace function global.sync_business_profile_legal_entity()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
begin
 perform global.ensure_default_legal_entity(new.workspace_id);
 return new;
end;
$$;
drop trigger if exists global_business_profile_legal_entity_sync on global.business_profiles;
create trigger global_business_profile_legal_entity_sync after insert or update of legal_name,country_code,
 currency_code,tax_jurisdiction_code,tax_registration_number on global.business_profiles
for each row execute function global.sync_business_profile_legal_entity();

create or replace function global.apply_financial_transaction_context()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_entity global.legal_entities%rowtype; v_branch_entity uuid;
begin
 if new.legal_entity_id is null then
  select * into v_entity from global.legal_entities where workspace_id=new.workspace_id
   and is_default and status='active' limit 1;
  if not found then
   perform global.ensure_default_legal_entity(new.workspace_id);
   select * into v_entity from global.legal_entities where workspace_id=new.workspace_id
    and is_default and status='active' limit 1;
  end if;
 else
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and id=new.legal_entity_id and status='active';
 end if;
 if not found then raise exception using errcode='23503',message='active_legal_entity_required'; end if;
 if new.country_code is not null and new.country_code<>v_entity.country_code then
  raise exception using errcode='23514',message='legal_entity_country_mismatch';
 end if;
 if new.functional_currency_code is not null and new.functional_currency_code<>v_entity.base_currency_code then
  raise exception using errcode='23514',message='functional_currency_mismatch';
 end if;
 new.legal_entity_id:=v_entity.id;
 new.country_code:=v_entity.country_code;
 new.functional_currency_code:=v_entity.base_currency_code;
 new.tax_jurisdiction_id:=coalesce(nullif(btrim(new.tax_jurisdiction_id),''),v_entity.default_tax_jurisdiction_id);
 if to_jsonb(new) ? 'branch_id' and (to_jsonb(new)->>'branch_id') is not null then
  select legal_entity_id into v_branch_entity from global.workspace_branches
   where workspace_id=new.workspace_id and id=(to_jsonb(new)->>'branch_id')::uuid and status='active';
  if not found then raise exception using errcode='23503',message='active_branch_required'; end if;
  if v_branch_entity is not null and v_branch_entity<>v_entity.id then
   raise exception using errcode='23514',message='branch_legal_entity_mismatch';
  end if;
 end if;
 return new;
end;
$$;

create or replace function global.apply_branch_legal_entity()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_entity global.legal_entities%rowtype;
begin
 if new.legal_entity_id is null then
  select * into v_entity from global.legal_entities where workspace_id=new.workspace_id
   and is_default and status='active' limit 1;
  if not found then
   perform global.ensure_default_legal_entity(new.workspace_id);
   select * into v_entity from global.legal_entities where workspace_id=new.workspace_id
    and is_default and status='active' limit 1;
  end if;
 else
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and id=new.legal_entity_id and status='active';
 end if;
 if not found then raise exception using errcode='23503',message='active_legal_entity_required'; end if;
 new.legal_entity_id:=v_entity.id;
 return new;
end;
$$;

revoke all on function global.ensure_default_legal_entity(uuid) from public,anon,authenticated;
revoke all on function global.provision_workspace_default_legal_entity() from public,anon,authenticated;
revoke all on function global.sync_business_profile_legal_entity() from public,anon,authenticated;
commit;
