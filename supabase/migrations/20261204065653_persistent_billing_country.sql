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

-- Workspace identifiers are text keys (for example, WS-<UUID>), not UUIDs.
-- Store billing addresses separately from public profile/workspace data.
CREATE TABLE IF NOT EXISTS public.billing_addresses (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id text NOT NULL,
  country_code text NOT NULL CHECK (country_code IN ('IN','US','GB','AE','CA','AU','SG')),
  first_line text NOT NULL CHECK (char_length(first_line) BETWEEN 1 AND 200),
  second_line text,
  city text NOT NULL CHECK (char_length(city) BETWEEN 1 AND 120),
  region text,
  postal_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.billing_addresses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own billing address" ON public.billing_addresses;
CREATE POLICY "Users can view their own billing address"
  ON public.billing_addresses FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own billing address" ON public.billing_addresses;
CREATE POLICY "Users can insert their own billing address"
  ON public.billing_addresses FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own billing address" ON public.billing_addresses;
CREATE POLICY "Users can update their own billing address"
  ON public.billing_addresses FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE ON public.billing_addresses TO authenticated;
