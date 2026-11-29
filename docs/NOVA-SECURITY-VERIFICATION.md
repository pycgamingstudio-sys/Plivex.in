# Nova security and production verification snapshot

Audit date: 2026-11-29  
Project: Plivex Supabase production project

This is a read-only database/security snapshot. It is evidence for the checks below, not a blanket security certification.

## Database access checks

- 141 tables across the `public` and `global` schemas were checked; all 141 had row-level security enabled.
- The Supabase security advisor identified 15 RLS-enabled tables without direct policies. The reviewed `public` and `global` tables in that set granted table privileges only to `service_role`; no direct `anon` or `authenticated` table grants were found.
- 73 `SECURITY DEFINER` functions executable by `authenticated` across `public` and `global` were checked. All 73 referenced `auth.uid()`, all 73 had a fixed `search_path`, and none were executable by `anon`.
- Nova's assistant write RPCs were separately checked for caller identity binding and fixed search paths. The generic Supabase advisor still reports authenticated-callable SECURITY DEFINER functions; those warnings must continue to be reviewed as functions are added.

## Nova-specific operational findings

- The server-managed `global.enterprise_rate_limits` table is RLS-enabled and service-role-only. Its existing RPC is also service-role-only; the Nova request quota implementation reuses this control without adding a new table or exposing a client RPC.
- `public.assistant_usage` had zero rows at audit time and is not evidence of active Nova usage accounting.
- `public.nova_request_metrics` was absent in production at audit time. The repository contains the persistence implementation/migration, but production p50/p95 evidence is not complete until that migration is applied and a representative sample window is collected.
- The production database did not contain `public.global_workspace_nova_analytics(uuid,integer)` at audit time, although Nova's Edge Function calls it. The consolidated PR adds a membership-gated aggregate RPC plus isolated cross-workspace integration coverage; Global aggregate analytics remain unavailable in production until that migration is reviewed and applied.
- The available production Nova metric logs contained only two samples in the queried window, both with request class `unknown`. Their p50/p95 values are not a representative SLO baseline.
- The 88 rows in `global.tax_rule_versions` covered IN, US, GB, AE, CA, AU and SG, but all 88 had status `draft`. No rule was promoted. Tax publication requires a qualified human review of authoritative sources; draft-test rules must not be presented as verified tax advice.
- A production backup/restore drill was not performed. No restore or destructive operation was run against production.

## What this does not prove

This snapshot does not replace authenticated cross-workspace browser tests, role-by-role business-action tests, production metric retention/alert delivery, tax-rule review, or a restore drill in an isolated environment. Do not mark those gates complete solely from this snapshot or from CI.
