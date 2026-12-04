-- Persist each account's billing country independently from its workspace's operating country.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS billing_country_code text;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_billing_country_code_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_billing_country_code_check
  CHECK (
    billing_country_code IS NULL
    OR billing_country_code IN ('IN','US','GB','AE','CA','AU','SG')
  );
