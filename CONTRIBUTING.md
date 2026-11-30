# Contributing to Plivex

## Engineering constraints

- Preserve React + Vite and Supabase unless an approved ADR changes the architecture.
- Preserve India, USA, UK, UAE, Canada, Australia, and Singapore support.
- Use the term **main workspace** for the cross-country workspace.
- Never place service-role keys, provider secrets, or private credentials in frontend code, Vite environment variables, commits, or logs.
- Treat applied Supabase migrations as immutable. Add a forward migration and a tested rollback/mitigation plan instead of rewriting history.
- Enforce workspace authorization in trusted server-side code and database policies; never trust client-provided role or workspace identifiers.

## Before opening a pull request

Run the checks relevant to the change:

```sh
npm ci
npm run verify:repo-hygiene
npm run test:membership
npm run test:global
npm run test:assistant
npm run lint
npm run typecheck
npm run build
VITE_APP_EDITION=unified npm run build
VITE_APP_EDITION=unified npm run verify:build-env
```

For database or Edge Function changes, also run the relevant Deno checks, SQL integration tests, and disposable migration replay. Record any checks that could not be run.

## Pull request expectations

- Keep changes scoped and explain the customer/business behavior affected.
- Include tests and evidence; do not claim a check passed unless it ran.
- Explain migration ordering, rollout dependencies, and rollback.
- Never merge a change that weakens workspace isolation or exposes secrets.
