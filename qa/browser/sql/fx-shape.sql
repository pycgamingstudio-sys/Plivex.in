do $$begin if current_database() <> 'plivex_migration_replay' then raise exception 'isolated only'; end if; end$$;
alter table public.invoices
add column if not exists functional_currency_code text,
add column if not exists fx_rate_used numeric(20,10),
add column if not exists fx_rate_source text,
add column if not exists fx_rate_effective_date date,
add column if not exists fx_rate_type text,
add column if not exists fx_rate_observed_at timestamptz,
add column if not exists fx_snapshot_status text;
create table if not exists public.workspace_fx_rates(workspace_id text, from_currency text,to_currency text,effective_date date,rate numeric(20,10),source text,rate_type text,observed_at timestamptz);
drop trigger if exists main_workspace_invoice_fx_snapshot on public.invoices;
CREATE TRIGGER main_workspace_invoice_fx_snapshot BEFORE INSERT OR UPDATE OF is_draft ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.capture_main_workspace_invoice_fx_snapshot();
drop trigger if exists enforce_workspace_invoice_currency on public.invoices;
CREATE TRIGGER enforce_workspace_invoice_currency BEFORE INSERT OR UPDATE OF workspace_id, currency, is_draft, tax_rate, cgst, sgst, igst ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.enforce_workspace_invoice_currency();