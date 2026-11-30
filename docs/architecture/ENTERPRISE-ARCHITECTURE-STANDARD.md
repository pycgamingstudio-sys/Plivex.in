# Plivex Enterprise Architecture Standard

## Purpose

This document defines the engineering standards for evolving Plivex into a maintainable, secure, testable, multi-country SaaS platform. It is an architecture contract, not a claim that every standard is already implemented.

## Non-negotiable product constraints

- Preserve the existing React + Vite frontend and Supabase backend unless an approved architecture decision explicitly changes them.
- Preserve all seven supported countries: India, United States, United Kingdom, United Arab Emirates, Canada, Australia, and Singapore.
- Preserve existing customer workflows, billing integrations, workspace semantics, and production data.
- The main workspace remains the cross-country workspace concept; do not invent a separate global workspace.
- Never commit secrets, service-role keys, or provider credentials to source control or frontend bundles.
- No destructive migration, bulk file deletion, or production data mutation without a reviewed rollback plan.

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

The inspected `main` tree contained 1,005 entries (including directories), with 387 paths under `src/`, 57 Edge Function `index.ts` entrypoints, 130 SQL migration files, and 176 test files. These counts are a point-in-time inventory, not a quality score. The tree also contains several deploy workflows and multiple application/configuration surfaces; their active ownership and deployment references must be confirmed before consolidation.

The following remain explicit audit tasks rather than assumed defects:
- Compare duplicated content by behavior, import graph, Git history, and deployment packaging before removal.
- Reconcile migration version collisions and recovered-remote migration history without rewriting applied migrations.
- Verify all exposed-schema RLS, storage policies, RPC grants, views, and `SECURITY DEFINER` functions against the live schema and disposable replay.
- Confirm production deployment source, Cloudflare account/site ownership, and rollback behavior.
- Inventory oversized React components and Edge Functions before extracting domain services.

These findings do not establish that the full application has passed a security or architecture audit.

## Definition of done

Plivex is not declared enterprise-grade because folders look tidy. The standard is met through clear domain boundaries, canonical business logic, enforceable security, reproducible migrations, automated tests, operational observability, documented decisions, and verified production-safe releases.
