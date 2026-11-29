# assistant-chat Edge Function

Supabase deploys `supabase/functions/assistant-chat/index.ts` as the Edge Function entrypoint (the default Supabase Functions convention; `supabase/config.toml` enables JWT verification).

The sibling `source/index.ts` is a parity snapshot used by regression tests. Keep it byte-for-byte aligned with the deployed entrypoint after normalizing central shared imports from `../../_shared/` to `../_shared/`.

The deployed entrypoint imports reviewed validators, request routing, analytics, observability and action executors from `supabase/functions/_shared/*.mjs`. Deploy those shared modules together with the function.

Regression tests verify root-entrypoint import resolution, source-snapshot parity, authenticated SSE completion, privacy-safe request metrics, and the allow-listed supplier, staff, CRM follow-up, stock-transfer, branch, permission and approval workflows.
