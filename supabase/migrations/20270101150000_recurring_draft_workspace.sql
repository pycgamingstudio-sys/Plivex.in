CREATE OR REPLACE FUNCTION public.enforce_plan_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_ws text;
  v_plan text;
  v_resource text := TG_ARGV[0];
  v_period text;
  v_limit int;
  v_used int;
  v_month date;
  v_dup boolean;
  v_feature text;
  v_client_id text;
  v_scheduled_draft boolean := false;
begin
  -- The postgres cron worker has no interactive profile. Validate the source
  -- against its active schedule before accepting the workspace from the row.
  if TG_TABLE_NAME = 'invoices' and session_user = 'postgres' and auth.uid() is null then
    if NEW.is_draft and NEW.status = 'Draft' then
      select exists (
        select 1 from public.recurring_invoice_schedules s
        join public.invoices i on i.id = s.source_invoice_id and i.workspace_id = s.workspace_id
        where s.workspace_id = NEW.workspace_id and s.status = 'active'
          and s.created_by = NEW.created_by and s.next_run_on = NEW.issue_date
          and s.next_run_on <= current_date
          and i.id::text = NEW.invoice_snapshot->>'recurringSourceInvoiceId'
          and i.client_id is not distinct from NEW.client_id and not i.is_draft
      ) into v_scheduled_draft;
    end if;
  end if;
  if v_scheduled_draft or auth.role() = 'service_role' or (auth.uid() is null and TG_TABLE_NAME = 'workspace_members') then
    v_ws := NEW.workspace_id;
  else
    select p.workspace_id into v_ws from public.profiles p where p.id = auth.uid();
    if v_ws is null then
      raise exception using errcode = '42501', message = 'WORKSPACE_REQUIRED';
    end if;
  end if;

  NEW.workspace_id := v_ws;
  NEW.created_at := clock_timestamp();

  if TG_TABLE_NAME = 'workspace_members' then
    NEW.owner_id := coalesce(auth.uid(), NEW.owner_id);
    if NEW.user_id is not distinct from NEW.owner_id then return NEW; end if;
  end if;


  if public.plivex_plans_v2_enabled() then
    if TG_TABLE_NAME='invoices' and upper(coalesce(to_jsonb(new)->>'currency',''))<>(select currency_code from public.workspace_settings where workspace_id=v_ws)
       and not public.plan_feature_allowed(v_ws,'multi_currency') then raise exception 'PLAN_FEATURE_LOCKED|multi_currency'; end if;
    v_client_id:=to_jsonb(new)->>'client_id';
    if not v_scheduled_draft and nullif(v_client_id,'') is not null then
      execute format('select exists(select 1 from public.%I where workspace_id=$1 and client_id=$2)',TG_TABLE_NAME) into v_dup using v_ws,v_client_id::uuid;
      if v_dup then return null; end if;
    end if;
    return new;
  end if;
  v_plan := public.current_plan(v_ws);
  v_month := public.workspace_cycle_start(v_ws);

  if v_resource = 'leads' then
    v_feature := 'lead_pipeline';
  elsif v_resource = 'team_members' then
    v_feature := 'team';
  elsif TG_TABLE_NAME = 'invoices'
    and upper(coalesce(to_jsonb(NEW)->>'currency', 'INR')) <>
      coalesce((
        select upper(trim(currency_code))
        from public.workspace_settings
        where workspace_id = v_ws
      ), 'INR') then
    v_feature := 'multi_currency';
  end if;

  if v_feature is not null and not public.plan_feature_allowed(v_ws, v_feature) then
    insert into public.plan_rejections(workspace_id, resource, plan, reason, actor_id)
    values(v_ws, v_feature, v_plan, 'PLAN_FEATURE_LOCKED', auth.uid());
    raise exception using errcode = 'P0001', message = format('PLAN_FEATURE_LOCKED|%s|pro', v_feature);
  end if;

  select period, max_count into v_period, v_limit
  from public.plan_limits where plan = v_plan and resource = v_resource;
  if v_limit is null then raise exception 'Missing plan limit for %/%', v_plan, v_resource; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_ws || ':' || v_resource, 0));

  -- client_id is not present on every resource table; read it generically.
  v_client_id := to_jsonb(NEW)->>'client_id';
  if not v_scheduled_draft and nullif(v_client_id, '') is not null then
    execute format('select exists(select 1 from public.%I where workspace_id=$1 and client_id=$2)', TG_TABLE_NAME)
      into v_dup using v_ws, v_client_id::uuid;
    if v_dup then return null; end if;
  end if;

  if v_period = 'month' then
    execute format(
      'select count(*)::int from public.%I where workspace_id=$1 and created_at >= ($2::date::timestamp at time zone ''Asia/Kolkata'') and created_at < (($2::date + interval ''1 month'')::timestamp at time zone ''Asia/Kolkata'')',
      TG_TABLE_NAME
    ) into v_used using v_ws, v_month;
  elsif v_resource = 'team_members' then
    select count(*)::int into v_used from public.workspace_members
    where workspace_id = v_ws and status::text in ('accepted','active') and user_id is distinct from owner_id;
  else
    execute format('select count(*)::int from public.%I where workspace_id=$1', TG_TABLE_NAME)
      into v_used using v_ws;
  end if;

  if v_used >= v_limit then
    insert into public.plan_rejections(workspace_id, resource, plan, max_count, reason, actor_id)
    values(v_ws, v_resource, v_plan, v_limit, 'PLAN_LIMIT_REACHED', auth.uid());
    raise exception using errcode = 'P0001', message = format('PLAN_LIMIT_REACHED|%s|%s|%s', v_resource, v_limit, v_plan);
  end if;

  if v_period = 'month' then
    insert into public.usage_counters(workspace_id, resource, month, used_count)
    values(v_ws, v_resource, v_month, v_used + 1)
    on conflict (workspace_id, resource, month)
    do update set used_count = excluded.used_count;
  end if;

  if TG_TABLE_NAME = 'invoices' then
    NEW.created_by := coalesce(auth.uid(), NEW.created_by);
    NEW.number := public.next_invoice_number(v_ws);
  end if;
  return NEW;
end
$function$
;
