begin;

-- Contract activation uses the existing reviewed workspace contract records.
-- Self-serve checkout identifiers belong to the existing Free, Basic and Pro catalogue.
insert into public.workspace_plan_catalogue(internal_plan_key,plan_version,display_name,lifecycle_status)
values('enterprise_contract',1,'Enterprise','active')
on conflict(internal_plan_key,plan_version) do nothing;

insert into public.workspace_entitlement_definitions(feature_key,description,metered)
values
 ('enterprise.consolidation','Multi-entity reporting in Main Workspace',false),
 ('enterprise.approvals','Advanced approval workflows',false),
 ('enterprise.audit_export','Audit and approved export features',false),
 ('enterprise.security_setup','Enterprise security setup coordination',false)
on conflict(feature_key) do nothing;

insert into public.workspace_plan_entitlement_map(internal_plan_key,plan_version,feature_key,enabled,limit_value)
select 'enterprise_contract',1,m.feature_key,m.enabled,m.limit_value
from public.workspace_plan_entitlement_map m where m.internal_plan_key='pro' and m.plan_version=1
on conflict(internal_plan_key,plan_version,feature_key) do nothing;

insert into public.workspace_plan_entitlement_map(internal_plan_key,plan_version,feature_key,enabled)
values ('enterprise_contract',1,'enterprise.consolidation',true),
 ('enterprise_contract',1,'enterprise.approvals',true),
 ('enterprise_contract',1,'enterprise.audit_export',true),
 ('enterprise_contract',1,'enterprise.security_setup',true)
on conflict(internal_plan_key,plan_version,feature_key) do nothing;

commit;
