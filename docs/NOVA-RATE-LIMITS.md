# Nova request quotas

Nova enforces authenticated, per-member request quotas before loading business context or calling an AI provider.

## Default limits

- 15 accepted requests per workspace member in a rolling 60-second window.
- 120 accepted requests per workspace member in a rolling 60-minute window.

The hourly counter is consumed before the burst counter so a request rejected by the burst limit still counts toward the hourly ceiling. Limits are currently fixed in `assistant-rate-limit.mjs`; changing them is a product-policy change and must be reviewed with the plan model.

## Enforcement

- The caller must first have a valid Supabase session and an active workspace context.
- The server derives a SHA-256 key from the workspace ID and authenticated user ID. Raw IDs are not sent to the rate-limit table.
- The Edge Function calls `public.global_consume_enterprise_rate_limit` with its server-only service-role client. The RPC is executable only by `service_role` and stores a second hash in `global.enterprise_rate_limits`.
- The table is RLS-enabled and grants direct access only to `service_role`.
- A rejected request returns HTTP 429 with a retry delay. If the server-side quota check cannot be performed, Nova fails closed with HTTP 503 rather than making an unmetered provider call.
- No user prompt, assistant response, email, or other business content is included in the rate-limit key or stored by this limiter.

## Verification

The unit suite covers deterministic workspace-scoped hashing, no raw ID leakage, both windows, exhausted windows, fail-closed behavior, and the database RPC bounds. CI runs this suite as part of `npm run test:assistant`.

This quota protects provider spend; it does not replace subscription entitlement checks, approval permissions, or the existing per-feature plan limits.
