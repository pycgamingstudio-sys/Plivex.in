# Instructions for AI coding agents

Read this file before changing source, configuration, database, or deployment files.

## Product invariants
- Preserve the React + Vite frontend and Supabase backend unless the owner approves an architecture decision.
- Preserve all seven supported countries: India (IN), United States (US), United Kingdom (GB), United Arab Emirates (AE), Canada (CA), Australia (AU), and Singapore (SG).
- Preserve existing customer workflows, workspace data, integrations, permissions, and production compatibility.
- Resolve country behavior from the selected workspace country; do not hard-code India assumptions into shared flows.
- Never put service-role keys, payment secrets, AI provider keys, or other privileged credentials in frontend code, VITE_* variables, or committed files.
- Applied SQL migrations are immutable. Add forward migrations; never rewrite or delete applied history to tidy folders.

## Workspace lifecycle — mandatory
- **Main Workspace is the only active Plivex workspace model.** All new workspace features, onboarding, routes, data access, and AI automation must target the authenticated Main Workspace.
- **The separate legacy “Global Workspace” application/concept is RETIRED.** Do not create, extend, revive, or add new dependencies on a separate Global Workspace, Global-only provisioning, or an isGlobalWorkspace branch.
- The old standalone UI at src/global/GlobalApp.jsx is legacy-only and is not the current application shell. Do not add features to it. Retain it pending a separate import/runtime/deployment compatibility audit; do not delete it merely to remove an old name.
- **Do not interpret src/global/ as retired.** It currently contains active shared multi-country domain logic, including country registry/capabilities, currency, localization, tax, invoice rules, and tests. Preserve and use those modules when appropriate.
- The word global in country-regional behavior, tax/accounting modules, database schema names, Edge Function names, or historical migration names does not by itself mean “Global Workspace.” Check call sites and tests.
- Global*-named UI components and global-* Edge Functions must be individually classified by current imports, route usage, deployed function references, and tests. Do not bulk-disable or rename them.
- Use the authenticated Main Workspace identity/context. Never invent a parallel workspace identifier or trust client-supplied workspace, role, country, or permission as authorization.

## Repository navigation
- Start with docs/architecture/REPOSITORY-MAP.md.
- Use docs/architecture/MODULE-OWNERSHIP.md to find the owning feature area.
- Follow docs/architecture/AI-REFACTOR-PLAYBOOK.md before moving, splitting, consolidating, or deleting files.
- Read docs/architecture/WORKSPACE-LIFECYCLE.md before touching workspace routing, onboarding, country selection, or legacy Global-named modules.
- Read the architecture standard and relevant ADRs before changing boundaries.

## Code organization rules
- Prefer bounded domain modules with explicit ownership over new catch-all folders.
- Keep route/page composition, UI components, domain rules, and infrastructure adapters separate where the existing architecture allows.
- Keep entrypoints thin; put reusable business rules in established canonical modules.
- Reuse existing modules before creating another implementation. Do not copy business logic between frontend and Edge Functions.
- Do not create empty directories or move files only to match a target diagram.
- Extract cohesive units from oversized files only after mapping imports, side effects, runtime contracts, and tests.
- Do not delete exact-content duplicates based on hashes alone. Confirm behavior, consumers, deployment packaging, history, and rollback first.
- Preserve generated/deployed snapshots and function-local copies until their deployment role is understood.

## Required workflow for every change
1. Inspect the owning module, imports/callers, tests, route or Edge Function deployment references, and relevant ADRs.
2. Make the smallest coherent change; preserve public exports and compatibility unless an approved migration changes them.
3. Add/update focused tests for changed behavior and architecture boundaries.
4. Run relevant tests and applicable checks: npm run verify:repo-hygiene, node scripts/verify-architecture-boundaries.mjs, npm run lint, npm run typecheck, and npm run build. Run global/assistant/membership suites when affected.
5. Record checks that could not be run. Never report an unrun check as passed.
6. For file moves, duplicate removal, or legacy retirement, include reference checks and a rollback plan.
7. Do not merge or deploy unless the owner authorized it and required checks passed.

## Do not do these things
- No broad folder moves, mass renames, whole-repository formatting, or mass duplicate deletion in one unreviewed operation.
- Do not modify production data, Supabase secrets, RLS policies, applied migrations, billing configuration, or deployment settings as part of code organization unless specifically authorized.
- Do not claim full repository reorganization, enterprise certification, or defect-free status based on documentation or a successful build alone.
