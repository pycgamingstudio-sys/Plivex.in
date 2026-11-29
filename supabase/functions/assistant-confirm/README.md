# assistant-confirm Edge Function

Supabase deploys `supabase/functions/assistant-confirm/index.ts` as the Edge Function entrypoint (the default Supabase Functions convention; `supabase/config.toml` enables JWT verification).

The sibling `source/index.ts` is a parity snapshot used by regression tests. Keep it byte-for-byte aligned with the deployed entrypoint after normalizing central shared imports from `../../_shared/` to `../_shared/`.

The deployed entrypoint imports authenticated workspace validators, idempotent executors, approval decisions and post-action verification from `supabase/functions/_shared/*.mjs`. Deploy those shared modules together with the function.

Regression tests verify root-entrypoint import resolution, tenant-scoped supplier/staff/CRM actions, and Main Workspace stock-adjustment, transfer, branch, member-permission and approval confirmations.
