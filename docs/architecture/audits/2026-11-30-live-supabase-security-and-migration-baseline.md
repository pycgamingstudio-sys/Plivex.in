# Live Supabase architecture and security baseline — 2026-11-30

- Project: `sqzpaiibmfsvarrkwkvb` (Plivex)
- Database: PostgreSQL 17.11
- Project status at inspection: `ACTIVE_HEALTHY`
- Inspection mode: read-only metadata, catalog queries, migration ledger, and Supabase advisors
- No production schema, data, grants, policies, functions, secrets, or deployments were changed during this inspection.

## Database inventory and RLS posture

Catalog inspection found:

| Schema | Tables | RLS enabled | RLS disabled | RLS enabled with no policies |
|---|---:|---:|---:|---:|
| `public` | 80 | 80 | 0 | 5 |
| `global` | 63 | 63 | 0 | 10 |
| `private` | 3 | 2 | 1 | 2 |

The 17 tables with RLS enabled but no policies had **zero direct SELECT/INSERT/UPDATE/DELETE grants** to either `anon` or `authenticated` in the catalog privilege check. They therefore remain default-deny through those roles at the inspected time. Do not add blanket policies to silence the advisor: first determine whether each table is intentionally accessed only through trusted server-side functions.

The single RLS-disabled table in `private` is a follow-up review item. Confirm that its schema is not exposed and that no role has direct access before changing it.

## SECURITY DEFINER and RPC posture

The catalog contained 184 `SECURITY DEFINER` functions across the inspected schemas:

- 166 in `public`
- 17 in `global`
- 1 in `private`

All 184 had an explicit function-level `search_path` setting. None was executable by `anon`. Seventy-two public-schema functions and two global-schema functions were executable by `authenticated`. The catalog scan found an `auth.uid()` reference in every authenticated-executable function in this set.

Supabase Security Advisor reports 72 warnings for authenticated users being able to execute `SECURITY DEFINER` functions. This is a review queue, not proof that all 72 functions are exploitable: several inspected definitions explicitly compare `auth.uid()` to the supplied user and/or verify workspace membership or role before reading or writing. Each callable function still requires a complete authorization review, including every branch, argument, nested helper, and table touched. Never bulk-revoke or switch these functions to `SECURITY INVOKER` without checking their call sites and RLS dependencies.

## Advisor findings requiring follow-up

- **Leaked password protection disabled:** one Auth warning. Enable compromised-password protection in the Supabase Auth security settings after reviewing the customer sign-in impact.
- **RLS enabled, no policy:** 17 informational findings. Catalog privilege checks found no direct `anon` or `authenticated` table grants for those tables; verify intended server-only access and schema exposure.
- **Authenticated SECURITY DEFINER execution:** 72 warnings. Continue per-function authorization review; the aggregate scan is not a substitute for source review.
- **Unused indexes:** performance advisor reported indexes without observed usage. Do not drop them based on this signal alone; the current traffic sample may be small, and some indexes protect less frequent critical queries or foreign-key operations.

## Migration history integrity

At inspection time:

- Supabase's live migration ledger contained 162 applied version records.
- `supabase/migrations/` contained 130 SQL files.
- `supabase/recovered_remote_migrations/` contained 41 recovered SQL files.
- The recovered archive's README/manifest describes a 2026-11-14 capture (52 ledger entries), so it is not a current reconciliation of the 2026-11-30 live ledger.
- Two local migration files share version `20261129000100`:
  - `20261129000100_main_workspace_nova_followup_idempotency.sql`
  - `20261129000100_nova_actual_cash_movement_analytics.sql`
- That duplicate version did not appear in the live applied ledger during this inspection.

Do not rename, delete, rewrite, replay, or mark migrations applied based only on filename counts. The next migration task is to refresh the remote ledger evidence, map each live version to its source SQL by version, basename, and normalized SQL content, resolve the unapplied duplicate timestamp safely, and prove the result with a disposable Supabase-compatible replay. Preserve the historical recovered archive as evidence; do not blindly replay it into production.

## Next verified implementation targets

1. Complete per-function review of the 74 authenticated-executable `SECURITY DEFINER` functions, including nested helper authorization and search-path safety.
2. Confirm schema exposure and intended server-only access for the 17 RLS/no-policy tables and the one RLS-disabled private table.
3. Enable leaked-password protection in Auth settings with an owner-reviewed configuration change.
4. Reconcile the live 162-entry migration ledger against the current repository and recovered SQL sources; resolve the duplicate local version before migration automation depends on it.
5. Continue modular extraction behind compatibility boundaries, with tests and CI-enforced dependency direction.

This report records a point-in-time read-only baseline. It does not certify the entire database, every function, every workspace authorization path, or the application as enterprise-ready.
