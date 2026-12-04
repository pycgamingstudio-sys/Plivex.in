-- Keep a valid default entity at all times and reject incomplete legal-entity updates.
begin;
create or replace function public.global_manage_legal_entity(
 p_workspace_id uuid,p_action text,p_entity_id uuid default null,p_legal_name text default null,
 p_country_code text default null,p_base_currency_code text default null,p_tax_jurisdiction_id text default null,
 p_registration_number text default null,p_timezone_name text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare
 v_user uuid:=auth.uid();v_role text;v_entity global.legal_entities%rowtype;v_id uuid;v_next_default uuid;
begin
 if v_user is null or p_workspace_id is null or p_action is null
  or p_action not in ('create','update','set_default','archive') then
  return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members where workspace_id=p_workspace_id
  and user_id=v_user and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':legal-entities',0));

 if p_action='create' then
  if nullif(trim(p_legal_name),'') is null or length(p_legal_name)>200
    or p_country_code is null or p_country_code not in ('IN','US','GB','AE','CA','AU','SG')
    or p_base_currency_code is null or p_base_currency_code !~ '^[A-Z]{3}$'
    or nullif(trim(p_tax_jurisdiction_id),'') is null then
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
  if p_country_code is null or p_base_currency_code is null
   or p_country_code is distinct from v_entity.country_code
   or p_base_currency_code is distinct from v_entity.base_currency_code then
   if exists(select 1 from global.workspace_branches where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.invoices where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.quotations where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.purchase_bills where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.purchase_orders where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.journal_entries where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.expenses where workspace_id=p_workspace_id and legal_entity_id=p_entity_id) then
    return jsonb_build_object('ok',false,'reason','entity_has_financial_history');
   end if;
  end if;
  if nullif(trim(p_legal_name),'') is null or length(p_legal_name)>200
    or p_country_code is null or p_country_code not in ('IN','US','GB','AE','CA','AU','SG')
    or p_base_currency_code is null or p_base_currency_code !~ '^[A-Z]{3}$'
    or nullif(trim(p_tax_jurisdiction_id),'') is null then
   return jsonb_build_object('ok',false,'reason','invalid_legal_entity');
  end if;
  update global.legal_entities set legal_name=trim(p_legal_name),country_code=p_country_code,
   base_currency_code=p_base_currency_code,default_tax_jurisdiction_id=trim(p_tax_jurisdiction_id),
   registration_number=nullif(trim(p_registration_number),''),timezone_name=nullif(trim(p_timezone_name),''),
   updated_at=now() where workspace_id=p_workspace_id and id=p_entity_id returning id into v_id;

 elsif p_action='set_default' then
  select * into v_entity from global.legal_entities where workspace_id=p_workspace_id and id=p_entity_id
   and status='active' for update;
  if not found then return jsonb_build_object('ok',false,'reason','legal_entity_not_found'); end if;
  update global.legal_entities set is_default=false,updated_at=now()
   where workspace_id=p_workspace_id and is_default;
  update global.legal_entities set is_default=true,updated_at=now()
   where workspace_id=p_workspace_id and id=p_entity_id returning id into v_id;

 elsif p_action='archive' then
  select * into v_entity from global.legal_entities where workspace_id=p_workspace_id and id=p_entity_id for update;
  if not found or v_entity.status<>'active' then return jsonb_build_object('ok',false,'reason','legal_entity_not_found'); end if;
  if exists(select 1 from global.workspace_branches where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.invoices where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.quotations where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.purchase_bills where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.purchase_orders where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.journal_entries where workspace_id=p_workspace_id and legal_entity_id=p_entity_id)
    or exists(select 1 from global.expenses where workspace_id=p_workspace_id and legal_entity_id=p_entity_id) then
   return jsonb_build_object('ok',false,'reason','entity_has_financial_history');
  end if;
  if v_entity.is_default then
   select id into v_next_default from global.legal_entities where workspace_id=p_workspace_id
    and id<>p_entity_id and status='active' order by created_at,id limit 1 for update;
   if v_next_default is null then return jsonb_build_object('ok',false,'reason','cannot_archive_last_active_entity'); end if;
   update global.legal_entities set is_default=false,updated_at=now()
    where workspace_id=p_workspace_id and id=p_entity_id;
   update global.legal_entities set is_default=true,updated_at=now()
    where workspace_id=p_workspace_id and id=v_next_default;
  end if;
  update global.legal_entities set status='archived',is_default=false,updated_at=now()
   where workspace_id=p_workspace_id and id=p_entity_id returning id into v_id;
 end if;

 if v_id is null then return jsonb_build_object('ok',false,'reason','legal_entity_action_failed'); end if;
 insert into global.audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'legal_entity.'||p_action,'legal_entity',v_id::text,jsonb_build_object('action',p_action));
 return jsonb_build_object('ok',true,'legal_entity_id',v_id,'action',p_action);
end;
$$;
revoke all on function public.global_manage_legal_entity(uuid,text,uuid,text,text,text,text,text,text) from public,anon;
grant execute on function public.global_manage_legal_entity(uuid,text,uuid,text,text,text,text,text,text) to authenticated;
commit;
