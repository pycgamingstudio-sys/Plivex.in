-- Keep the global schema private. Only the Edge service may read this projection.
create view public.tax_gateway_rules with (security_invoker=true) as
select country_code,jurisdiction_id,currency_code,tax_code,version,treatment,effective_from,
       effective_to,reviewed_on,reviewed_by,source_url,components,status
from global.tax_rule_versions where status in ('verified','draft');
revoke all on public.tax_gateway_rules from public, anon, authenticated, service_role;
grant select on public.tax_gateway_rules to service_role;
notify pgrst, 'reload schema';
