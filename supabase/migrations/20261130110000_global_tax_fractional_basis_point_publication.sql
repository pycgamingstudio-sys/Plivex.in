-- Allow verified fractional basis-point tax rates in the controlled publisher.
-- The seed includes legitimate 997.5 bps (Quebec QST) and decimal state rates.
-- Publication remains service_role-only; this migration does NOT publish draft rows.
begin;

create or replace function public.global_publish_tax_rule_version(p_rule_id uuid, p_reviewer text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, global
as $function$
declare
  v_rule global.tax_rule_versions%rowtype;
  v_source_ok boolean;
  v_component_count integer;
  v_total_rate numeric;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    return jsonb_build_object('ok',false,'code','SERVICE_ROLE_REQUIRED');
  end if;
  if p_rule_id is null or length(btrim(coalesce(p_reviewer,''))) not between 1 and 120 then
    return jsonb_build_object('ok',false,'code','INVALID_REVIEW_INPUT');
  end if;

  select * into v_rule
  from global.tax_rule_versions
  where id=p_rule_id
  for update;

  if not found or v_rule.status <> 'draft' then
    return jsonb_build_object('ok',false,'code','DRAFT_RULE_REQUIRED');
  end if;

  if (v_rule.country_code='IN' and v_rule.currency_code<>'INR')
    or (v_rule.country_code='US' and v_rule.currency_code<>'USD')
    or (v_rule.country_code='GB' and v_rule.currency_code<>'GBP')
    or (v_rule.country_code='AE' and v_rule.currency_code<>'AED')
    or (v_rule.country_code='CA' and v_rule.currency_code<>'CAD')
    or (v_rule.country_code='AU' and v_rule.currency_code<>'AUD')
    or (v_rule.country_code='SG' and v_rule.currency_code<>'SGD')
    or v_rule.country_code not in ('IN','US','GB','AE','CA','AU','SG') then
    return jsonb_build_object('ok',false,'code','COUNTRY_CURRENCY_MISMATCH');
  end if;

  if v_rule.country_code in ('US','CA') and nullif(btrim(v_rule.jurisdiction_id),'') is null then
    return jsonb_build_object('ok',false,'code','JURISDICTION_REQUIRED');
  end if;

  -- taxadmin.org is the Federation of Tax Administrators' state-agency directory.
  -- Its presence is accepted as a jurisdiction-reference source only; the
  -- service-role publisher still represents an explicit human review attestation.
  v_source_ok := case v_rule.country_code
    when 'IN' then v_rule.source_url ~* '^https://([a-z0-9-]+\.)*(cbic-gst\.gov\.in|gst\.gov\.in)(/|$)'
    when 'US' then v_rule.source_url ~* '^https://(([a-z0-9-]+\.)*[a-z0-9-]+\.gov|www\.taxadmin\.org)(/|$)'
    when 'GB' then v_rule.source_url ~* '^https://([a-z0-9-]+\.)*gov\.uk(/|$)'
    when 'AE' then v_rule.source_url ~* '^https://(tax\.gov\.ae|mof\.gov\.ae)(/|$)'
    when 'CA' then v_rule.source_url ~* '^https://(www\.)?(canada\.ca|revenuquebec\.ca|gouv\.qc\.ca)(/|$)'
    when 'AU' then v_rule.source_url ~* '^https://([a-z0-9-]+\.)*ato\.gov\.au(/|$)'
    when 'SG' then v_rule.source_url ~* '^https://([a-z0-9-]+\.)*iras\.gov\.sg(/|$)'
    else false
  end;

  if not coalesce(v_source_ok,false)
    or jsonb_typeof(v_rule.components)<>'array'
    or jsonb_array_length(v_rule.components)<1
    or jsonb_array_length(v_rule.components)>8 then
    return jsonb_build_object('ok',false,'code','RULE_SOURCE_OR_COMPONENT_INVALID');
  end if;

  -- Accept numeric JSON rates with at most one meaningful decimal bps.
  -- Tolerance absorbs IEEE-754 JSON serialization noise such as 422.49999999999994.
  if exists (
    select 1
    from jsonb_array_elements(v_rule.components) c
    where coalesce(c->>'id','')=''
      or jsonb_typeof(c->'rateBps') <> 'number'
      or (c->>'rateBps')::numeric < 0
      or (c->>'rateBps')::numeric > 10000
      or abs((c->>'rateBps')::numeric - round((c->>'rateBps')::numeric,1)) > 0.000001
  ) then
    return jsonb_build_object('ok',false,'code','RULE_SOURCE_OR_COMPONENT_INVALID');
  end if;

  select count(*), coalesce(sum(round((c->>'rateBps')::numeric,1)),0)
    into v_component_count, v_total_rate
  from jsonb_array_elements(v_rule.components) c;

  if v_total_rate > 10000
    or v_component_count <> (
      select count(distinct c->>'id')
      from jsonb_array_elements(v_rule.components) c
    ) then
    return jsonb_build_object('ok',false,'code','RULE_SOURCE_OR_COMPONENT_INVALID');
  end if;

  if exists (
    select 1
    from global.tax_rule_versions other
    where other.id<>v_rule.id
      and other.status='verified'
      and other.country_code=v_rule.country_code
      and coalesce(other.jurisdiction_id,'')=coalesce(v_rule.jurisdiction_id,'')
      and other.tax_code=v_rule.tax_code
      and other.treatment=v_rule.treatment
      and daterange(other.effective_from,coalesce(other.effective_to,'infinity'::date),'[]')
        && daterange(v_rule.effective_from,coalesce(v_rule.effective_to,'infinity'::date),'[]')
  ) then
    return jsonb_build_object('ok',false,'code','OVERLAPPING_VERIFIED_RULE');
  end if;

  update global.tax_rule_versions
  set status='verified', reviewed_on=current_date, reviewed_by=btrim(p_reviewer)
  where id=p_rule_id;

  return jsonb_build_object(
    'ok',true,
    'ruleId',p_rule_id,
    'version',v_rule.version,
    'fractionalBasisPointsSupported',true
  );
end;
$function$;

revoke all on function public.global_publish_tax_rule_version(uuid,text) from public, anon, authenticated;
grant execute on function public.global_publish_tax_rule_version(uuid,text) to service_role;

comment on function public.global_publish_tax_rule_version(uuid,text) is
  'Service-role-only controlled draft-to-verified publisher. Supports fractional basis points; caller must supply the human reviewer identity. Publication is an explicit review attestation and does not imply tax/legal advice.';

commit;
