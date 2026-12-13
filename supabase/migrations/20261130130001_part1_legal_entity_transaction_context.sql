-- Part 1 domain context: legal entity, statutory jurisdiction, branch ownership and
-- functional currency are distinct from the Main Workspace and transaction currency.
begin;

create table if not exists global.legal_entities (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references global.workspaces(id) on delete cascade,
 legal_name text not null check(length(btrim(legal_name)) between 1 and 200),
 country_code text not null check(country_code in ('IN','US','GB','AE','CA','AU','SG')),
 registration_number text,
 base_currency_code text not null check(base_currency_code ~ '^[A-Z]{3}$'),
 default_tax_jurisdiction_id text not null check(length(btrim(default_tax_jurisdiction_id)) between 1 and 100),
 timezone_name text,
 status text not null default 'active' check(status in ('active','archived')),
 is_default boolean not null default false,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,id)
);
create unique index if not exists global_legal_entities_one_default_uidx
 on global.legal_entities(workspace_id) where is_default and status='active';
create index if not exists global_legal_entities_workspace_status_idx
 on global.legal_entities(workspace_id,status);

insert into global.legal_entities(workspace_id,legal_name,country_code,registration_number,base_currency_code,
 default_tax_jurisdiction_id,created_by,is_default)
select w.id,
 coalesce(nullif(btrim(bp.legal_name),''),w.name),
 coalesce(bp.country_code,w.country_code),
 nullif(btrim(bp.tax_registration_number),''),
 coalesce(bp.currency_code,w.currency_code),
 coalesce(nullif(btrim(bp.tax_jurisdiction_code),''),coalesce(bp.country_code,w.country_code)),
 w.created_by,true
from global.workspaces w
left join global.business_profiles bp on bp.workspace_id=w.id
where coalesce(bp.country_code,w.country_code) in ('IN','US','GB','AE','CA','AU','SG')
on conflict do nothing;

alter table global.workspace_branches add column if not exists legal_entity_id uuid;
update global.workspace_branches b set legal_entity_id=le.id
from global.legal_entities le
where le.workspace_id=b.workspace_id and le.is_default and b.legal_entity_id is null;
do $$
begin
 if not exists(select 1 from pg_constraint where conname='workspace_branches_legal_entity_fk') then
  alter table global.workspace_branches add constraint workspace_branches_legal_entity_fk
   foreign key(workspace_id,legal_entity_id) references global.legal_entities(workspace_id,id) on delete restrict;
 end if;
end $$;

-- All financial source documents retain the original transaction currency in currency_code.
-- The new functional currency is the entity's books currency; presentation currency remains a
-- reporting preference and is deliberately not persisted as a transaction attribute.
-- Keep DDL and data backfill in separate SQL commands. PostgreSQL can reject
-- ALTER TABLE inside the same DO command that has queued row-trigger events.
do $$
declare t text;
begin
 foreach t in array array['invoices','quotations','purchase_bills','purchase_orders','journal_entries','expenses'] loop
  if to_regclass('global.'||t) is not null then
   execute format('alter table global.%I add column if not exists legal_entity_id uuid',t);
   execute format('alter table global.%I add column if not exists country_code text',t);
   execute format('alter table global.%I add column if not exists functional_currency_code text',t);
   execute format('alter table global.%I add column if not exists tax_jurisdiction_id text',t);
  end if;
 end loop;
end $$;

-- Backfill existing documents after all required columns exist.
do $$
declare t text;
begin
 foreach t in array array['invoices','quotations','purchase_bills','purchase_orders','journal_entries','expenses'] loop
  if to_regclass('global.'||t) is not null then
   execute format('update global.%I d set legal_entity_id=le.id,country_code=le.country_code, functional_currency_code=le.base_currency_code, tax_jurisdiction_id=le.default_tax_jurisdiction_id from global.legal_entities le where le.workspace_id=d.workspace_id and le.is_default and d.legal_entity_id is null',t);
  end if;
 end loop;
end $$;

-- Enforce the new invariants only after the backfill command has completed.
do $$
declare t text;
begin
 foreach t in array array['invoices','quotations','purchase_bills','purchase_orders','journal_entries','expenses'] loop
  if to_regclass('global.'||t) is not null then
   execute format('alter table global.%I alter column legal_entity_id set not null',t);
   execute format('alter table global.%I alter column country_code set not null',t);
   execute format('alter table global.%I alter column functional_currency_code set not null',t);
   execute format('alter table global.%I add constraint %I foreign key(workspace_id,legal_entity_id) references global.legal_entities(workspace_id,id) on delete restrict',t,t||'_legal_entity_fk');
   execute format('alter table global.%I add constraint %I check(country_code in (''IN'',''US'',''GB'',''AE'',''CA'',''AU'',''SG''))',t,t||'_country_code_supported');
   execute format('alter table global.%I add constraint %I check(functional_currency_code ~ ''^[A-Z]{3}$'')',t,t||'_functional_currency_format');
   execute format('create index if not exists %I on global.%I(workspace_id,legal_entity_id)',t||'_legal_entity_idx',t);
  end if;
 end loop;
end $$;
create or replace function global.apply_financial_transaction_context()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_entity global.legal_entities%rowtype; v_branch_entity uuid;
begin
 if new.legal_entity_id is null then
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and is_default and status='active' limit 1;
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

do $$
declare t text;
begin
 foreach t in array array['invoices','quotations','purchase_bills','purchase_orders','journal_entries','expenses'] loop
  if to_regclass('global.'||t) is not null then
   execute format('drop trigger if exists %I on global.%I',t||'_financial_context_guard',t);
   execute format('create trigger %I before insert or update of legal_entity_id,country_code,functional_currency_code,tax_jurisdiction_id on global.%I for each row execute function global.apply_financial_transaction_context()',t||'_financial_context_guard',t);
  end if;
 end loop;
end $$;

create or replace function global.apply_branch_legal_entity()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_entity global.legal_entities%rowtype;
begin
 if new.legal_entity_id is null then
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and is_default and status='active' limit 1;
 else
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and id=new.legal_entity_id and status='active';
 end if;
 if not found then raise exception using errcode='23503',message='active_legal_entity_required'; end if;
 new.legal_entity_id:=v_entity.id;
 return new;
end;
$$;
drop trigger if exists workspace_branches_legal_entity_guard on global.workspace_branches;
create trigger workspace_branches_legal_entity_guard before insert or update of legal_entity_id
 on global.workspace_branches for each row execute function global.apply_branch_legal_entity();

create or replace function public.global_manage_legal_entity(
 p_workspace_id uuid,p_action text,p_entity_id uuid default null,p_legal_name text default null,
 p_country_code text default null,p_base_currency_code text default null,p_tax_jurisdiction_id text default null,
 p_registration_number text default null,p_timezone_name text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid();v_role text;v_entity global.legal_entities%rowtype;v_id uuid;
begin
 if v_user is null or p_workspace_id is null or p_action not in ('create','update','set_default','archive') then
  return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':legal-entities',0));
 if p_action='create' then
  if nullif(trim(p_legal_name),'') is null or length(p_legal_name)>200
    or p_country_code not in ('IN','US','GB','AE','CA','AU','SG')
    or p_base_currency_code !~ '^[A-Z]{3}$' or nullif(trim(p_tax_jurisdiction_id),'') is null then
   return jsonb_build_object('ok',false,'reason','invalid_legal_entity');
  end if;
  insert into global.legal_entities(workspace_id,legal_name,country_code,registration_number,base_currency_code,
   default_tax_jurisdiction_id,timezone_name,created_by,is_default)
  values(p_workspace_id,trim(p_legal_name),p_country_code,nullif(trim(p_registration_number),''),
   p_base_currency_code,trim(p_tax_jurisdiction_id),nullif(trim(p_timezone_name),''),v_user,false)
  returning id into v_id;
 elsif p_action='update' then
  select * into v_entity from global.legal_entities where workspace_id=p_workspace_id and id=p_entity_id for update;
  if not found or v_entity.status<>'active' then return jsonb_build_object('ok',false,'reason','legal_entity_not_found'); end if;
  if p_country_code is distinct from v_entity.country_code or p_base_currency_code is distinct from v_entity.base_currency_code then
   if exists(select 1 from global.invoices where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.purchase_bills where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.journal_entries where workspace_id=p_workspace_id and legal_entity_id=p_entity_id) then
    return jsonb_build_object('ok',false,'reason','entity_has_financial_history');
   end if;
  end if;
  if nullif(trim(p_legal_name),'') is null or length(p_legal_name)>200
    or p_country_code not in ('IN','US','GB','AE','CA','AU','SG')
    or p_base_currency_code !~ '^[A-Z]{3}$' or nullif(trim(p_tax_jurisdiction_id),'') is null then
   return jsonb_build_object('ok',false,'reason','invalid_legal_entity');
  end if;
  update global.legal_entities set legal_name=trim(p_legal_name),country_code=p_country_code,
   base_currency_code=p_base_currency_code,default_tax_jurisdiction_id=trim(p_tax_jurisdiction_id),
   registration_number=nullif(trim(p_registration_number),''),timezone_name=nullif(trim(p_timezone_name),''),
   updated_at=now() where workspace_id=p_workspace_id and id=p_entity_id returning id into v_id;
 elsif p_action='set_default' then
  update global.legal_entities set is_default=false,updated_at=now()
   where workspace_id=p_workspace_id and is_default;
  update global.legal_entities set is_default=true,updated_at=now()
   where workspace_id=p_workspace_id and id=p_entity_id and status='active' returning id into v_id;
 elsif p_action='archive' then
  update global.legal_entities set status='archived',is_default=false,updated_at=now()
   where workspace_id=p_workspace_id and id=p_entity_id and status='active'
   and not exists(select 1 from global.workspace_branches b where b.workspace_id=p_workspace_id and b.legal_entity_id=p_entity_id)
   and not exists(select 1 from global.invoices i where i.workspace_id=p_workspace_id and i.legal_entity_id=p_entity_id)
   and not exists(select 1 from global.purchase_bills p where p.workspace_id=p_workspace_id and p.legal_entity_id=p_entity_id)
   returning id into v_id;
 end if;
 if v_id is null then return jsonb_build_object('ok',false,'reason','legal_entity_action_failed'); end if;
 insert into global.audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'legal_entity.'||p_action,'legal_entity',v_id::text,jsonb_build_object('action',p_action));
 return jsonb_build_object('ok',true,'legal_entity_id',v_id,'action',p_action);
end;
$$;

alter table global.legal_entities enable row level security;
revoke all on global.legal_entities from public,anon,authenticated;
grant select on global.legal_entities to authenticated;
grant all on global.legal_entities to service_role;
drop policy if exists global_legal_entities_select_member on global.legal_entities;
create policy global_legal_entities_select_member on global.legal_entities for select to authenticated
 using(global.is_workspace_member(workspace_id));
revoke all on function global.apply_financial_transaction_context() from public,anon,authenticated;
revoke all on function global.apply_branch_legal_entity() from public,anon,authenticated;
revoke all on function public.global_manage_legal_entity(uuid,text,uuid,text,text,text,text,text,text) from public,anon;
grant execute on function public.global_manage_legal_entity(uuid,text,uuid,text,text,text,text,text,text) to authenticated;

commit;
')',t,t||'_functional_currency_format');
   execute format('create index if not exists %I on global.%I(workspace_id,legal_entity_id)',t||'_legal_entity_idx',t);
  end if;
 end loop;
end $;

create or replace function global.apply_financial_transaction_context()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_entity global.legal_entities%rowtype; v_branch_entity uuid;
begin
 if new.legal_entity_id is null then
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and is_default and status='active' limit 1;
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

do $$
declare t text;
begin
 foreach t in array array['invoices','quotations','purchase_bills','purchase_orders','journal_entries','expenses'] loop
  if to_regclass('global.'||t) is not null then
   execute format('drop trigger if exists %I on global.%I',t||'_financial_context_guard',t);
   execute format('create trigger %I before insert or update of legal_entity_id,country_code,functional_currency_code,tax_jurisdiction_id on global.%I for each row execute function global.apply_financial_transaction_context()',t||'_financial_context_guard',t);
  end if;
 end loop;
end $$;

create or replace function global.apply_branch_legal_entity()
returns trigger language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_entity global.legal_entities%rowtype;
begin
 if new.legal_entity_id is null then
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and is_default and status='active' limit 1;
 else
  select * into v_entity from global.legal_entities
   where workspace_id=new.workspace_id and id=new.legal_entity_id and status='active';
 end if;
 if not found then raise exception using errcode='23503',message='active_legal_entity_required'; end if;
 new.legal_entity_id:=v_entity.id;
 return new;
end;
$$;
drop trigger if exists workspace_branches_legal_entity_guard on global.workspace_branches;
create trigger workspace_branches_legal_entity_guard before insert or update of legal_entity_id
 on global.workspace_branches for each row execute function global.apply_branch_legal_entity();

create or replace function public.global_manage_legal_entity(
 p_workspace_id uuid,p_action text,p_entity_id uuid default null,p_legal_name text default null,
 p_country_code text default null,p_base_currency_code text default null,p_tax_jurisdiction_id text default null,
 p_registration_number text default null,p_timezone_name text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid();v_role text;v_entity global.legal_entities%rowtype;v_id uuid;
begin
 if v_user is null or p_workspace_id is null or p_action not in ('create','update','set_default','archive') then
  return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=v_user and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':legal-entities',0));
 if p_action='create' then
  if nullif(trim(p_legal_name),'') is null or length(p_legal_name)>200
    or p_country_code not in ('IN','US','GB','AE','CA','AU','SG')
    or p_base_currency_code !~ '^[A-Z]{3}$' or nullif(trim(p_tax_jurisdiction_id),'') is null then
   return jsonb_build_object('ok',false,'reason','invalid_legal_entity');
  end if;
  insert into global.legal_entities(workspace_id,legal_name,country_code,registration_number,base_currency_code,
   default_tax_jurisdiction_id,timezone_name,created_by,is_default)
  values(p_workspace_id,trim(p_legal_name),p_country_code,nullif(trim(p_registration_number),''),
   p_base_currency_code,trim(p_tax_jurisdiction_id),nullif(trim(p_timezone_name),''),v_user,false)
  returning id into v_id;
 elsif p_action='update' then
  select * into v_entity from global.legal_entities where workspace_id=p_workspace_id and id=p_entity_id for update;
  if not found or v_entity.status<>'active' then return jsonb_build_object('ok',false,'reason','legal_entity_not_found'); end if;
  if p_country_code is distinct from v_entity.country_code or p_base_currency_code is distinct from v_entity.base_currency_code then
   if exists(select 1 from global.invoices where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.purchase_bills where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.journal_entries where workspace_id=p_workspace_id and legal_entity_id=p_entity_id) then
    return jsonb_build_object('ok',false,'reason','entity_has_financial_history');
   end if;
  end if;
  if nullif(trim(p_legal_name),'') is null or length(p_legal_name)>200
    or p_country_code not in ('IN','US','GB','AE','CA','AU','SG')
    or p_base_currency_code !~ '^[A-Z]{3}$' or nullif(trim(p_tax_jurisdiction_id),'') is null then
   return jsonb_build_object('ok',false,'reason','invalid_legal_entity');
  end if;
  update global.legal_entities set legal_name=trim(p_legal_name),country_code=p_country_code,
   base_currency_code=p_base_currency_code,default_tax_jurisdiction_id=trim(p_tax_jurisdiction_id),
   registration_number=nullif(trim(p_registration_number),''),timezone_name=nullif(trim(p_timezone_name),''),
   updated_at=now() where workspace_id=p_workspace_id and id=p_entity_id returning id into v_id;
 elsif p_action='set_default' then
  update global.legal_entities set is_default=false,updated_at=now()
   where workspace_id=p_workspace_id and is_default;
  update global.legal_entities set is_default=true,updated_at=now()
   where workspace_id=p_workspace_id and id=p_entity_id and status='active' returning id into v_id;
 elsif p_action='archive' then
  update global.legal_entities set status='archived',is_default=false,updated_at=now()
   where workspace_id=p_workspace_id and id=p_entity_id and status='active'
   and not exists(select 1 from global.workspace_branches b where b.workspace_id=p_workspace_id and b.legal_entity_id=p_entity_id)
   and not exists(select 1 from global.invoices i where i.workspace_id=p_workspace_id and i.legal_entity_id=p_entity_id)
   and not exists(select 1 from global.purchase_bills p where p.workspace_id=p_workspace_id and p.legal_entity_id=p_entity_id)
   returning id into v_id;
 end if;
 if v_id is null then return jsonb_build_object('ok',false,'reason','legal_entity_action_failed'); end if;
 insert into global.audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'legal_entity.'||p_action,'legal_entity',v_id::text,jsonb_build_object('action',p_action));
 return jsonb_build_object('ok',true,'legal_entity_id',v_id,'action',p_action);
end;
$$;

alter table global.legal_entities enable row level security;
revoke all on global.legal_entities from public,anon,authenticated;
grant select on global.legal_entities to authenticated;
grant all on global.legal_entities to service_role;
drop policy if exists global_legal_entities_select_member on global.legal_entities;
create policy global_legal_entities_select_member on global.legal_entities for select to authenticated
 using(global.is_workspace_member(workspace_id));
revoke all on function global.apply_financial_transaction_context() from public,anon,authenticated;
revoke all on function global.apply_branch_legal_entity() from public,anon,authenticated;
revoke all on function public.global_manage_legal_entity(uuid,text,uuid,text,text,text,text,text,text) from public,anon;
grant execute on function public.global_manage_legal_entity(uuid,text,uuid,text,text,text,text,text,text) to authenticated;

commit;
