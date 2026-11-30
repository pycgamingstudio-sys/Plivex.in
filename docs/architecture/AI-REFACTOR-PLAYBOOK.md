# AI-safe repository refactor playbook

Use this process for AI-assisted organization and refactoring. The goal is to make Plivex easier to evolve with AI while preserving production behavior.

## 1. Locate the owner
1. Read root AGENTS.md.
2. Read REPOSITORY-MAP.md and MODULE-OWNERSHIP.md.
3. Search imports, exports, route registrations, API invocations, Edge Function names, SQL references and tests.
4. Read related ADRs and existing verification scripts.
5. Confirm whether a file is active, legacy, generated, deployment-pinned or historical.

## 2. Classify before changing
- ACTIVE — imported, routed, invoked, deployed or covered by current workflows.
- SHARED — used by multiple active domains; keep a canonical owner.
- LEGACY-REVIEW — not in the active route but may have data, deployment, external or rollback dependencies.
- GENERATED/SNAPSHOT — deployment or build artifact; preserve until its source/consumer is understood.
- HISTORICAL-IMMUTABLE — applied migration, recovered migration record, audit evidence or historical implementation record.

A file hash match does not determine this classification.

## 3. Make a bounded change
- Refactor one cohesive domain or one clearly bounded responsibility at a time.
- Preserve public exports and compatibility adapters while consumers migrate.
- Prefer extracting pure functions and services with focused tests over moving entire page trees.
- Avoid circular dependencies and frontend imports of Edge Function source or server-only code.
- Preserve all seven supported countries.
- Never introduce a separate Global Workspace concept. Follow WORKSPACE-LIFECYCLE.md.

## 4. Verification
Run checks appropriate to the touched surface:

```bash
npm run verify:repo-hygiene
node scripts/verify-architecture-boundaries.mjs
npm run test:membership
npm run test:global
npm run test:assistant
npm run test:workspace
npm run lint
npm run typecheck
npm run build
```

For a narrow change, at minimum run its focused test plus architecture checks and build. For database changes, also run migration replay and tenant/RLS probes in a disposable environment. Record checks not run and why.

## 5. File move / deletion checklist
Before a move or deletion, confirm:
- No static or dynamic import remains.
- No route, lazy import, Supabase function invocation, SQL reference, workflow, build config or deployment manifest references the old path/name.
- No external webhook, scheduled job, dashboard, manual runbook or rollback process relies on it.
- Behavior is covered by tests before and after the change.
- The PR includes a rollback/recovery path.
- Applied migrations and recovered history are not rewritten or deleted.

## 6. Completion report
Report only evidence-backed facts: files added/changed/moved/deleted; ownership clarified; exact checks run and pass/fail/skipped; compatibility and rollback notes; remaining risks.

A tidy-looking tree or documentation-only change is not proof that the whole repository has been physically reorganized.
