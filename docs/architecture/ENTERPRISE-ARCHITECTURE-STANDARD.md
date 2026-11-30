# Plivex Enterprise Architecture Standard

## Purpose

This document defines the engineering standards for evolving Plivex into a maintainable, secure, testable, multi-country SaaS platform. It is an architecture contract, not a claim that every standard is already implemented.

## Non-negotiable product constraints

- Preserve the existing React + Vite frontend and Supabase backend unless an approved architecture decision explicitly changes them.
- Preserve all seven supported countries: India, United States, United Kingdom, United Arab Emirates, Canada, Australia, and Singapore.
- Preserve existing customer workflows, billing integrations, workspace semantics, and production data.
- Main Workspace is the only active workspace model across all seven supported countries; the former standalone Global Workspace concept is retired.
- Do not extend the legacy standalone UI at `src/global/GlobalApp.jsx`. Do not confuse that retired workspace concept with the active shared multi-country modules under `src/global/` (tax, country, currency, localization, accounting and related rules).
- Never commit secrets, service-role keys, or provider credentials to source control or frontend bundles.
- No destructive migration, bulk file deletion, or production data mutation without a reviewed rollback plan.

## Workspace lifecycle and naming

Main Workspace is the only active workspace model. The retired standalone Global Workspace UI/concept must not receive new features or new dependencies. The old `src/global/GlobalApp.jsx` is retained as legacy-review material until runtime, import, deployment and rollback dependencies are audited. The `src/global/` directory itself is active shared multi-country domain code; its country, tax, currency, localization, invoice and accounting modules must not be bulk-renamed or deleted because of the word “global”. See [the workspace lifecycle policy](WORKSPACE-LIFECYCLE.md).

## Target architecture principles

1. **Modular monolith first.** Keep clear domain boundaries inside the existing deployable frontend and Supabase Edge Functions. Do not introduce microservices without measured operational need.
2. **Single source of truth.** Shared business rules live in one canonical module. Consumers import or package that module; copied implementations are not maintained independently.
3. **Domain ownership.** Organize code by business capability (identity/access, workspaces, customers/CRM, catalog/inventory, purchasing, sales/invoicing, accounting/tax, payments/subscriptions, notifications, analytics, AI/Nova).
4. **Thin transport adapters.** React pages and Edge Function entrypoints handle routing, authentication context, request/response mapping, and orchestration. Domain rules belong in testable services.
5. **Explicit contracts.** Validate inputs at boundaries; use typed schemas, stable error codes, idempotency for writes, and versioned contracts where compatibility requires it.
6. **Security by default.** Enforce tenant/workspace isolation in database policies and server-side authorization. Never trust client-supplied role, workspace, country, totals, or permission claims.
7. **Observable operations.** Use structured logs, correlation/request IDs, bounded retries, timeouts, metrics, and actionable alerts. Avoid logging secrets or sensitive business payloads.
8. **Testable design.** Unit-test domain rules, contract-test Edge Functions and database interactions, and retain end-to-end coverage for critical customer journeys.
9. **Migration discipline.** Treat migrations as immutable history. Recovered migrations must be reconciled and documented; never delete or rewrite applied migrations to make the tree look tidy.
10. **Incremental modernization.** Refactor behind compatibility boundaries in small reviewable changes. Every change must build, lint, pass relevant tests, and have a rollback path.

## Repository organization direction

The following is a target direction, not an instruction to move all files in one change:

- `src/app/`: application bootstrap, routing, providers, and composition.
- `src/domains/<domain>/`: domain UI, hooks, schemas, services, and domain tests.
- `src/shared/`: genuinely cross-domain UI primitives and utilities.
- `src/infrastructure/`: Supabase client, external provider adapters, telemetry.
- `supabase/functions/<use-case>/`: thin Edge Function entrypoints.
- `supabase/functions/_shared/`: canonical server-side shared modules only.
- `supabase/migrations/`: immutable ordered database migrations.
- `supabase/tests/` and domain test folders: database, contract, and unit tests.
- `docs/architecture/`: architecture decisions, diagrams, ownership, and operational runbooks.

Do not create empty folders or move code solely to match this diagram. Migrate one bounded domain at a time.

## Refactoring workflow

For every candidate duplicate or legacy file:

1. Confirm its Git history, imports, deployment references, and runtime usage.
2. Identify the canonical implementation and compare behavior, not only file hashes.
3. Add or strengthen tests that lock in current behavior.
4. Redirect consumers to the canonical implementation.
5. Run build, lint, typecheck, and targeted tests; run broader suites when feasible.
6. Remove the redundant copy only after references and deployment packaging are proven safe.
7. Record the change, verification evidence, and rollback method.

Exact-content matches are investigation leads, not automatic deletion approvals. In particular, generated deployment snapshots, function-local source copies, assets, and migration files require separate treatment.

## Quality gates

A refactor is complete only when applicable checks pass:

- `npm run build`
- `npm run lint`
- `npm run typecheck`
- relevant `npm test` scripts (including global, assistant, and membership suites)
- Supabase migration replay / schema checks in a disposable environment
- critical-flow integration tests for authentication, workspace isolation, invoices, tax, payments, inventory, and Nova

Record skipped checks explicitly. A passing build alone is not proof of runtime correctness.

## Architecture decision records

Material decisions must be recorded under `docs/architecture/decisions/` with:
- Context and problem
- Decision and alternatives
- Security and data implications
- Compatibility and migration plan
- Tests and operational consequences
- Reversal strategy

## Initial audit findings (2026-11-30 repository tree inspection)

The inspected `main` Git tree at `adc0763dd4e8879b033dca70a3dfbde7e3708cf0` contained 1,032 entries (919 files and 113 directories), with 366 files under `src/`, 54 Edge Function `index.ts` entrypoints, 132 SQL migration files, and 218 test-named files (based on a path/name heuristic). These counts are a point-in-time inventory, not a quality score. See [the repository map](REPOSITORY-MAP.md) for the current layout and counting definitions. The tree also contains several deploy workflows and multiple application/configuration surfaces; their active ownership and deployment references must be confirmed before consolidation.

The following remain explicit audit tasks rather than assumed defects:
- Compare duplicated content by behavior, import graph, Git history, and deployment packaging before removal.
- Reconcile migration version collisions and recovered-remote migration history without rewriting applied migrations.
- Re-run the committed tenant-isolation SQL probe in disposable environments and wire it into the database CI job; its live Supabase run passed on 2026-11-30.
- Confirm production deployment source, Cloudflare account/site ownership, and rollback behavior.
- Inventory oversized React components and Edge Functions before extracting domain services.

These findings do not establish that the full application has passed a security or architecture audit.

## Live multi-tenant RLS verification (2026-11-30)

**Status: verified for the inspected live database scope (`public`, `global`, and `storage`).** This is an evidence-backed verification of the current schema, not a claim that every application path or all enterprise security controls are complete.

The live Supabase catalog audit and committed `supabase/tests/tenant-isolation.sql` probe established:

- All 143 regular/partitioned tables in `public` and `global` have RLS enabled; none were found with RLS disabled.
- All 10 tables in `storage` have RLS enabled.
- The 15 `public`/`global` tables with RLS but no policy have no direct `anon` or `authenticated` table grants. They fail closed.
- Storage's no-policy metadata tables remain protected by RLS. The synthetic non-member probe confirmed direct reads of storage metadata and objects return no rows. The only configured bucket observed was private `logos`; `storage.objects` policies scope access by bucket and workspace role.
- The only client-accessible view found was `global.invoice_reconciliation`; it is configured with `security_invoker=true`.
- No `public`/`global` RLS policy uses user-editable `user_metadata` for authorization. The unconditional policies found are limited to authenticated read-only plan catalog tables and a `service_role`-only rate-limit table.
- Of 72 `public` `SECURITY DEFINER` functions executable by `authenticated`, all 72 include an `auth.uid()` identity check and a pinned `search_path`; none are executable by `anon`. The callable quotation wrapper checks `p_user_id = auth.uid()`; its lower-level 12-argument overload is not executable by `authenticated`.
- Authenticated users do not have column-level `UPDATE` privileges on `profiles.role` or `profiles.workspace_id`.
- A synthetic non-member identity was tested against an actual workspace selected from the database. Membership evaluated false, and the identity could not read that workspace's global clients/invoices, legacy public clients/invoices, or storage metadata/objects. The test transaction was rolled back.

The Supabase Security Advisor still reports generic findings for 17 RLS-enabled tables without policies (15 in `public`/`global`, plus 2 in `private`) and 72 authenticated-callable `SECURITY DEFINER` functions. The inspected `public`/`global` no-policy tables have no client grants, and the callable functions passed the identity/search-path checks above; these findings are retained as review signals rather than hidden. A separate warning remains for disabled leaked-password protection and is outside this RLS verification.

The SQL probe is committed as a regression artifact and has been executed against the live project. It still needs to be wired into the disposable-database CI workflow. This verification does not cover every Edge Function authorization path, private-schema policy, external provider, or production load/security test.

## Live team membership scaling verification (2026-11-30)

**Status: team-directory scaling and member-mutation foundation verified and deployed. This is not a claim that the complete business-module or branch-scoped RBAC matrix is finished.**

- The former 1,000-row team response cap is replaced by keyset pagination (100 rows per UI page; API accepts 1–200) using the stable `(created_at, id)` cursor. Aggregate role/status counts are computed in the database, not from the currently loaded page.
- Added a partial unique index allowing at most one accepted/active membership per `(workspace_id, user_id)`, plus indexes for keyset team pages and active-member quota lookups. The live migration preflight found no duplicate accepted/active memberships and no active profile/membership role-workspace mismatches.
- Role changes and removals now use a service-role-only `SECURITY DEFINER` transaction that locks the actor, owner, and target membership; updates `workspace_members` and `profiles`; and writes the audit event atomically. A profile-sync or audit failure aborts the entire transaction.
- Owner identity is resolved from the actor's active membership and the actual owner membership row; it no longer assumes the first admin row is the owner.
- Live Supabase migration history records `20261130101110` (`enterprise_workspace_team_rbac`). `supabase/tests/team-rbac.sql` passed against the live database in a rollback-only transaction. The disposable-database CI job also applies the migration and runs this SQL regression probe.
- The updated `get-workspace-team` and `manage-workspace-member` Edge Functions are active at version 16; `send-team-invite` is active at version 18 with the hardened shared team helper. The unified production Cloudflare Worker build and deployment completed successfully.

### Remaining RBAC scope

The current main-workspace permission override/delegation constraints still cover nine keys only: `approval.request`, `approval.decide`, `approval.read`, `audit.read`, `export.request`, `fx.convert`, `branch.read`, `invoice.read`, and `invoice.create`. The inspected schema has no branch/warehouse-to-member assignment table. Therefore module-wide fine-grained permissions and branch/warehouse-scoped data visibility remain open work. No 500/1,000/5,000-member load test has been run; pagination and index design are verified functionally, not capacity-certified.

## Definition of done

Plivex is not declared enterprise-grade because folders look tidy. The standard is met through clear domain boundaries, canonical business logic, enforceable security, reproducible migrations, automated tests, operational observability, documented decisions, and verified production-safe releases.
