begin;

-- Clients have an explicit lifecycle state; existing records remain active.
alter table public.clients
  add column if not exists status text not null default 'active';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.clients'::regclass
      and conname='clients_status_check'
  ) then
    alter table public.clients
      add constraint clients_status_check check (status in ('active','inactive'));
  end if;
end;
$$;

-- The support UI reads tickets through the workspace-scoped RLS policy.
-- The missing table-level SELECT grant caused PostgREST 403/permission errors
-- even though the support_tickets_read policy already existed.
grant select on public.workspace_support_tickets to authenticated;

create or replace function public.main_workspace_convert_lead_to_client(
  p_workspace_id text,
  p_lead_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_lead public.leads%rowtype;
  v_client_id uuid;
  v_email text;
  v_phone text;
  v_match_count integer:=0;
  v_won_stage text;
  v_lost_stage text;
  v_lock_key text;
  v_lock_keys text[]:=array[]::text[];
  v_linked_lead_id uuid;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'employee'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select * into v_lead
  from public.leads
  where workspace_id=p_workspace_id and id=p_lead_id
  for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','lead_not_found');
  end if;

  if not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])
    and v_lead.owner_id is distinct from v_user then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  if v_lead.client_id is not null then
    return jsonb_build_object(
      'ok',true,'client_id',v_lead.client_id,'duplicate',true,
      'linked_existing',true,'client_linked',true
    );
  end if;

  select name into v_won_stage
  from public.workspace_crm_stages
  where workspace_id=p_workspace_id and is_active and is_won
  order by position,name limit 1;
  select name into v_lost_stage
  from public.workspace_crm_stages
  where workspace_id=p_workspace_id and is_active and is_lost
  order by position,name limit 1;
  v_won_stage:=coalesce(v_won_stage,'Won');

  if lower(coalesce(v_lead.stage,''))=lower(coalesce(v_lost_stage,'Lost')) then
    return jsonb_build_object('ok',false,'reason','lost_lead_cannot_convert');
  end if;
  if length(btrim(coalesce(v_lead.name,'')))<1 then
    return jsonb_build_object('ok',false,'reason','lead_name_required');
  end if;

  v_email:=nullif(lower(btrim(coalesce(v_lead.email,''))),'');
  v_phone:=nullif(regexp_replace(coalesce(v_lead.phone,''),'[^0-9]','','g'),'');
  if v_phone is not null and length(v_phone)<7 then v_phone:=null; end if;

  if v_email is not null then
    v_lock_keys:=array_append(v_lock_keys,p_workspace_id||':client-email:'||v_email);
  end if;
  if v_phone is not null then
    v_lock_keys:=array_append(v_lock_keys,p_workspace_id||':client-phone:'||v_phone);
  end if;
  if cardinality(v_lock_keys)=0 then
    v_lock_keys:=array_append(v_lock_keys,p_workspace_id||':lead-convert:'||p_lead_id::text);
  end if;

  -- Stable ordering prevents crossed-email/phone conversion deadlocks.
  for v_lock_key in select unnest(v_lock_keys) order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended(v_lock_key,0));
  end loop;

  select count(distinct c.id)::integer into v_match_count
  from public.clients c
  where c.workspace_id=p_workspace_id
    and (
      (v_email is not null and lower(btrim(coalesce(c.email,'')))=v_email)
      or (v_phone is not null and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g')=v_phone)
    );

  if v_match_count>1 then
    return jsonb_build_object(
      'ok',false,'reason','duplicate_client_conflict','candidate_count',v_match_count
    );
  elsif v_match_count=1 then
    select c.id into v_client_id
    from public.clients c
    where c.workspace_id=p_workspace_id
      and (
        (v_email is not null and lower(btrim(coalesce(c.email,'')))=v_email)
        or (v_phone is not null and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g')=v_phone)
      )
    order by c.created_at,c.id limit 1
    for update;

    -- A client can be linked to only one lead by leads_ws_client_id_uq.
    -- Reuse that client without attempting a second unique link.
    select l.id into v_linked_lead_id
    from public.leads l
    where l.workspace_id=p_workspace_id
      and l.client_id=v_client_id
      and l.id<>p_lead_id
    order by l.created_at,l.id
    limit 1
    for update;

    if v_linked_lead_id is not null then
      update public.leads
      set stage=v_won_stage,updated_at=now()
      where workspace_id=p_workspace_id and id=p_lead_id;

      insert into public.lead_activities(
        workspace_id,lead_id,activity_type,body,created_by
      ) values (
        p_workspace_id,p_lead_id,'note',
        'Lead converted. Existing client '||v_client_id::text||
        ' is already linked to lead '||v_linked_lead_id::text||
        '; no duplicate client link was created.',
        v_user
      );

      return jsonb_build_object(
        'ok',true,'client_id',v_client_id,'duplicate',true,
        'linked_existing',true,'client_linked',false,
        'already_linked_to_lead_id',v_linked_lead_id,'won_stage',v_won_stage
      );
    end if;

    update public.leads
    set client_id=v_client_id,stage=v_won_stage,updated_at=now()
    where workspace_id=p_workspace_id and id=p_lead_id;

    insert into public.lead_activities(
      workspace_id,lead_id,activity_type,body,created_by
    ) values (
      p_workspace_id,p_lead_id,'note',
      'Lead linked to existing client '||v_client_id::text,
      v_user
    );

    return jsonb_build_object(
      'ok',true,'client_id',v_client_id,'duplicate',true,
      'linked_existing',true,'client_linked',true,'won_stage',v_won_stage
    );
  end if;

  begin
    insert into public.clients(workspace_id,name,company,email,phone)
    values (
      p_workspace_id,btrim(v_lead.name),
      nullif(btrim(coalesce(v_lead.company,'')),''),
      nullif(btrim(coalesce(v_lead.email,'')),''),
      nullif(btrim(coalesce(v_lead.phone,'')),'')
    )
    returning id into v_client_id;
  exception when unique_violation then
    return jsonb_build_object('ok',false,'reason','duplicate_client_conflict');
  end;

  begin
    update public.leads
    set client_id=v_client_id,stage=v_won_stage,updated_at=now()
    where workspace_id=p_workspace_id and id=p_lead_id;
  exception when unique_violation then
    delete from public.clients c
    where c.workspace_id=p_workspace_id and c.id=v_client_id
      and not exists(
        select 1 from public.leads l
        where l.workspace_id=p_workspace_id and l.client_id=v_client_id
      );
    return jsonb_build_object(
      'ok',false,'reason','client_already_linked_to_another_lead'
    );
  end;

  insert into public.lead_activities(
    workspace_id,lead_id,activity_type,body,created_by
  ) values (
    p_workspace_id,p_lead_id,'note',
    'Lead converted to client '||v_client_id::text,
    v_user
  );

  return jsonb_build_object(
    'ok',true,'client_id',v_client_id,'duplicate',false,
    'linked_existing',false,'client_linked',true,'won_stage',v_won_stage
  );
end;
$function$;

revoke all on function public.main_workspace_convert_lead_to_client(text,uuid)
  from public,anon;
grant execute on function public.main_workspace_convert_lead_to_client(text,uuid)
  to authenticated;

commit;
