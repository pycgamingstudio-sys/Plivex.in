-- Stage 2: complete server-side lifecycle management for configurable CRM stages.
begin;

create or replace function public.main_workspace_manage_crm_stage(
  p_workspace_id text,
  p_stage_id uuid default null,
  p_name text default null,
  p_position integer default null,
  p_is_won boolean default false,
  p_is_lost boolean default false,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_stage public.workspace_crm_stages%rowtype;
  v_name text := nullif(btrim(p_name), '');
  v_position integer;
  v_has_leads boolean;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id, array['admin'::app_role,'manager'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  if p_is_won and p_is_lost then
    return jsonb_build_object('ok',false,'reason','invalid_terminal_flags');
  end if;

  if p_stage_id is null then
    if v_name is null or length(v_name)>48 or p_position is not null or p_is_won or p_is_lost or not p_is_active then
      return jsonb_build_object('ok',false,'reason','invalid_stage');
    end if;
    select coalesce(max(position)+1,0) into v_position
      from public.workspace_crm_stages where workspace_id=p_workspace_id;
    insert into public.workspace_crm_stages(workspace_id,name,position,created_by)
      values(p_workspace_id,v_name,v_position,v_user)
      returning * into v_stage;
  else
    select * into v_stage from public.workspace_crm_stages
      where workspace_id=p_workspace_id and id=p_stage_id for update;
    if not found then return jsonb_build_object('ok',false,'reason','stage_not_found'); end if;

    if not p_is_active then
      select exists(select 1 from public.leads
        where workspace_id=p_workspace_id and stage=v_stage.name) into v_has_leads;
      if v_has_leads then
        return jsonb_build_object('ok',false,'reason','stage_has_leads');
      end if;
    end if;

    if v_name is not null and length(v_name)>48 then
      return jsonb_build_object('ok',false,'reason','invalid_stage_name');
    end if;

    if v_name is not null and v_name is distinct from v_stage.name then
      update public.leads set stage=v_name,updated_at=now()
        where workspace_id=p_workspace_id and stage=v_stage.name;
    end if;

    update public.workspace_crm_stages
      set name=coalesce(v_name,v_stage.name),
          position=coalesce(p_position,v_stage.position),
          is_won=p_is_won,
          is_lost=p_is_lost,
          is_active=p_is_active,
          updated_at=now()
      where workspace_id=p_workspace_id and id=p_stage_id
      returning * into v_stage;
  end if;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,
      case when p_stage_id is null then 'crm.stage_created' else 'crm.stage_updated' end,
      'crm_stage',v_stage.id::text,
      jsonb_build_object('name',v_stage.name,'position',v_stage.position,
        'is_won',v_stage.is_won,'is_lost',v_stage.is_lost,'is_active',v_stage.is_active));

  return jsonb_build_object('ok',true,'stage',jsonb_build_object(
    'id',v_stage.id,'name',v_stage.name,'position',v_stage.position,
    'is_won',v_stage.is_won,'is_lost',v_stage.is_lost,'is_active',v_stage.is_active
  ));
exception
  when unique_violation then
    return jsonb_build_object('ok',false,'reason','stage_name_or_terminal_conflict');
end;
$function$;

revoke all on function public.main_workspace_manage_crm_stage(text,uuid,text,integer,boolean,boolean,boolean) from public,anon;
grant execute on function public.main_workspace_manage_crm_stage(text,uuid,text,integer,boolean,boolean,boolean) to authenticated;

commit;
