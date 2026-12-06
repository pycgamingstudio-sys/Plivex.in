-- A quotation is a price estimate. Accounting and invoice issuance resolve
-- their own rules and never consume this client-editable document snapshot.
alter table public.quotations
  add column if not exists tax_estimate jsonb
  check (tax_estimate is null or (
    jsonb_typeof(tax_estimate) = 'object'
    and octet_length(tax_estimate::text) <= 12000
    and tax_estimate ?& array['rule','subtotalMinor','discountMinor','shippingMinor','taxMinor','totalMinor']
  ));
