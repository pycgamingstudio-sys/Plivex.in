begin;

alter table public.api_cache_vault
  drop constraint if exists api_cache_vault_provider_key_check;
alter table public.api_cache_vault
  add constraint api_cache_vault_provider_key_check
  check (provider_key in ('taxautomator','avatcado','rel_tax','canada_sales_tax'));

alter table public.api_usage_monthly
  drop constraint if exists api_usage_monthly_provider_key_check;
alter table public.api_usage_monthly
  add constraint api_usage_monthly_provider_key_check
  check (provider_key in ('taxautomator','avatcado','rel_tax','canada_sales_tax'));

alter table public.api_cache_incidents
  drop constraint if exists api_cache_incidents_provider_key_check;
alter table public.api_cache_incidents
  add constraint api_cache_incidents_provider_key_check
  check (provider_key in ('taxautomator','avatcado','rel_tax','canada_sales_tax'));

commit;
