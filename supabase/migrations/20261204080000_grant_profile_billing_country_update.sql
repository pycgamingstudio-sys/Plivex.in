-- Allow signed-in users to update only their own billing country column.
-- Row ownership remains enforced by the existing profiles UPDATE RLS policy.
GRANT UPDATE (billing_country_code) ON TABLE public.profiles TO authenticated;
