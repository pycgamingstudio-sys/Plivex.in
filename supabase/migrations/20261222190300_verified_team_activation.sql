-- Preserve all installed invoice, currency and non-team checks verbatim.
do $qa$
declare
  original text := pg_get_functiondef('public.enforce_plan_update_guard()'::regprocedure);
  marker text;
  revised text;
begin
  if position('public.plivex_plans_v2_enabled()' in original)>0 then raise exception 'Unexpected activation guard'; end if;
  marker:=substring(original from '(?i)SELECT\s+max_count\s+INTO\s+v_limit\s+FROM\s+public\.plan_limits\s+WHERE\s+plan\s*=\s*v_plan\s+AND\s+resource\s*=\s*''team_members''');
  if marker is null then raise exception 'Team limit lookup not located'; end if;
  revised:=replace(original,marker,$swap$
    IF public.plivex_plans_v2_enabled() THEN
      -- Share the insert guard lock. An invited seat is already reserved.
      PERFORM pg_advisory_xact_lock(hashtextextended(NEW.workspace_id,842));
      IF NEW.role::text='accountant' AND NOT public.plan_feature_allowed(NEW.workspace_id,'accountant') THEN
        RAISE EXCEPTION 'PLAN_FEATURE_LOCKED|accountant';
      END IF;
      SELECT count(*)::int INTO v_used FROM public.workspace_members
        WHERE workspace_id=NEW.workspace_id AND status::text IN ('invited','accepted','active')
          AND (user_id IS NULL OR user_id IS DISTINCT FROM owner_id) AND id IS DISTINCT FROM NEW.id
          AND (role::text='accountant')=(NEW.role::text='accountant');
      IF NEW.role::text='accountant' THEN
        PERFORM plivex_billing.check_capacity(NEW.workspace_id,'accountants',1,v_used);
      ELSE
        PERFORM plivex_billing.check_capacity(NEW.workspace_id,'team_members',1,v_used+1);
      END IF;
      RETURN NEW;
    END IF;

$swap$||marker);
  execute revised;
end $qa$;
