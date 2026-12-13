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
  v_count integer;
  v_old_name text;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id, array['admin'::app_role,'manager'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if v_name is null or length(v_name)>48 or coalesce(p_is_won,false) and coalesce(p_is_lost,false) then
    return jsonb_build_object('ok',false,'reason','invalid_stage');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':crm-stages',0));
  if p_stage_id is null then
    if p_position is not null or coalesce(p_is_won,false) or coalesce(p_is_lost,false) or not coalesce(p_is_active,true) then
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
    v_old_name:=v_stage.name;

    if not coalesce(p_is_active,true) and v_stage.is_active then
      if exists(select 1 from public.leads where workspace_id=p_workspace_id and stage=v_stage.name) then
        return jsonb_build_object('ok',false,'reason','stage_has_leads');
      end if;
      select count(*) into v_count from public.workspace_crm_stages
        where workspace_id=p_workspace_id and is_active and id<>p_stage_id;
      if v_count=0 then return jsonb_build_object('ok',false,'reason','last_active_stage'); end if;
    end if;

    update public.workspace_crm_stages
      set name=v_name,is_won=coalesce(p_is_won,false),is_lost=coalesce(p_is_lost,false),
          is_active=coalesce(p_is_active,true),updated_at=now()
      where workspace_id=p_workspace_id and id=p_stage_id
      returning * into v_stage;

    if v_old_name is distinct from v_name then
      update public.leads set stage=v_name,updated_at=now()
        where workspace_id=p_workspace_id and stage=v_old_name;
    end if;

    if p_position is not null then
      select greatest(0,least(p_position,count(*)-1)) into v_position
        from public.workspace_crm_stages where workspace_id=p_workspace_id and is_active;
      with ordered as (
        select id,row_number() over(order by
          case when id=p_stage_id then v_position else position end,
          case when id=p_stage_id then 0 else 1 end,position,name
        )-1 as next_position
        from public.workspace_crm_stages
        where workspace_id=p_workspace_id and is_active
      )
      update public.workspace_crm_stages st set position=o.next_position,updated_at=now()
        from ordered o where st.workspace_id=p_workspace_id and st.id=o.id;
      select * into v_stage from public.workspace_crm_stages
        where workspace_id=p_workspace_id and id=p_stage_id;
    end if;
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
