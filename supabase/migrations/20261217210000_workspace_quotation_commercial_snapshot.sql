-- Preserve the complete commercial quotation snapshot across devices and sessions.
-- Tax calculations remain owned by the existing Tax Engine.
begin;
alter table public.quotations
  add column if not exists client_email text not null default '',
  add column if not exists business_name text not null default '',
  add column if not exists shipping numeric(18,2) not null default 0,
  add column if not exists flat_discount numeric(18,2) not null default 0,
  add column if not exists pct_discount numeric(7,4) not null default 0,
  add column if not exists payment_instructions text not null default '',
  add column if not exists terms text not null default '',
  add column if not exists attachment_name text not null default '',
  add column if not exists signature text not null default '',
  add column if not exists design text not null default 'classic',
  add column if not exists tax_context jsonb;
alter table public.quotations
  drop constraint if exists quotations_sell_shipping_nonnegative,
  drop constraint if exists quotations_sell_flat_discount_nonnegative,
  drop constraint if exists quotations_sell_pct_discount_range,
  drop constraint if exists quotations_sell_design_allowed,
  drop constraint if exists quotations_sell_tax_context_object;
alter table public.quotations
  add constraint quotations_sell_shipping_nonnegative check (shipping >= 0),
  add constraint quotations_sell_flat_discount_nonnegative check (flat_discount >= 0),
  add constraint quotations_sell_pct_discount_range check (pct_discount between 0 and 100),
  add constraint quotations_sell_design_allowed check (design in ('classic','modern','minimal','executive','elegant')),
  add constraint quotations_sell_tax_context_object check (
    tax_context is null or (jsonb_typeof(tax_context) = 'object' and octet_length(tax_context::text) <= 16000)
  );
commit;
