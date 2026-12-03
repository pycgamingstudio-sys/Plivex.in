# Instructions for AI coding agents

Read this file before changing source, configuration, database, or deployment files.

## Product invariants
- Preserve the React + Vite frontend and Supabase backend unless the owner approves an architecture decision.
- Preserve all seven supported countries: India (IN), United States (US), United Kingdom (GB), United Arab Emirates (AE), Canada (CA), Australia (AU), and Singapore (SG).
- Preserve existing customer workflows, workspace data, integrations, permissions, and production compatibility.
- Resolve country behavior from the selected workspace country; do not hard-code India assumptions into shared flows.
- Never put service-role keys, payment secrets, AI provider keys, or other privileged credentials in frontend code, VITE_* variables, or committed files.
- Applied SQL migrations are immutable. Add forward migrations; never rewrite or delete applied history to tidy folders.

## Pricing screens — mandatory, read before any pricing or checkout change
- Plivex currently has **two distinct in-app pricing entry points**. They are not interchangeable and a change to one does not update the other:
  1. **Main Dashboard pricing/paywall (canonical primary pricing experience):** `src/lib/paywall.jsx` — opened from the Dashboard's current-plan/Active/Renew/plan-status area. This is the primary plan-selection and upgrade experience. New pricing behavior and checkout routing must be implemented here unless the owner explicitly changes this decision.
  2. **Invoice Desk / Invoice Tax pricing modal (separate secondary/legacy entry point):** `src/components/invoice/InvoicePricingModal.jsx` — composed by `src/pages/Home.jsx`. It is a separate screen with its own displayed plan catalogue and must not be assumed to share the Dashboard modal's UI or state.
- **Critical:** changing `src/components/landing/PricingSection.jsx` updates neither of the above automatically. It is the public landing-page pricing section and is a third surface.
- Before modifying pricing, inspect all relevant surfaces plus their checkout handlers, country/currency resolution, plan IDs, and tests. Verify the exact entry point the owner reported.
- Keep plan names, amounts, billing periods, country/currency rules, and provider routing consistent across active surfaces. India routes to Cashfree; configured international workspaces route to Paddle. Do not change provider secrets, prices, tax, subscription activation, or webhooks without explicit authorization.
- The owner's current direction is that the Dashboard paywall is the **main/canonical pricing experience**. The Invoice Desk / Invoice Tax pricing modal is secondary/legacy and must not become the source of truth. Do not delete or bypass it blindly: first map its trigger, invoice-desk dependencies, checkout callback, current-plan state, and tests. If consolidating it, make its entry point open/reuse the canonical Dashboard pricing experience and remove duplicate pricing logic only after regression tests prove invoice creation, tax editing, and navigation remain intact.
- See [PRICING-SCREEN-OWNERSHIP.md](docs/architecture/PRICING-SCREEN-OWNERSHIP.md) for the screen map, owner decision, and safe consolidation procedure.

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


## AI navigation and dependency rules
- Before a feature change, read DEPENDENCY-MAP.md, MODULE-OWNERSHIP.md and the relevant folder-level AGENTS.md.
- Keep the repository map, dependency map, module ownership and test guide synchronized when module ownership or runtime boundaries change.
- Treat EDGE-FUNCTION-CATALOG.md as the inventory of first-level `supabase/functions/<function>/index.ts` deployment entrypoints. Never rename or move a function folder just to make the tree look tidy; browser invocations, webhooks, schedules, Supabase config and external callers depend on stable names.
- Treat `assistant-chat/index.ts` and `assistant-confirm/index.ts` as separate Nova trust boundaries: chat may prepare proposals; confirmation validates and performs authorized writes.
- Put pure, runtime-portable Nova parsing and validation helpers in `supabase/functions/_shared/` and add Node-testable `.mjs` tests where possible. Do not create more nested copies under function-local `_shared/` without proving the active deployment consumer.
- Exact duplicate groups are review items, not deletion instructions. Follow DUPLICATE-REVIEW.md and verify imports, function packaging, deployed snapshots, SQL history and rollback before any consolidation.
- Large-file extraction is encouraged only for cohesive responsibilities with focused tests. Do not split a file merely to reach an arbitrary line or byte count.
- The old standalone Global Workspace route and UI remain legacy-review only. Do not add features there; do not remove the compatibility route or old files until the non-unified build and rollback references are audited.
