# Testing and verification guide

## Fast focused checks

| Surface | Command |
| --- | --- |
| Invoice document helpers | `npm run test:invoice-utils` |
| Nova shared validators, planner, policy and models | `npm run test:assistant` |
| Nova conversation parser extraction | `node --test supabase/functions/_shared/assistant-conversation-parsers.test.mjs` |
| Nova action validation extraction | `npm run test:nova-action-validation` |
| Dashboard membership | `npm run test:membership` |
| Workspace identity and helpers | `npm run test:workspace` |
| Multi-country / workspace / tax regressions | `npm run test:global` |
| Workspace business insight rules | `node --test src/global/tests/operational-insights.test.mjs` |
| Durable business insight RLS / scheduler | `psql -X -v ON_ERROR_STOP=1 -f supabase/tests/workspace-business-insights.integration.sql` after its migration is applied |
| Repository path hygiene | `npm run verify:repo-hygiene` |
| Architecture boundaries | `node scripts/verify-architecture-boundaries.mjs` |
| Architecture boundary parser tests | `npm run test:architecture` |
| AI navigation, local import resolution and duplicate registry | `npm run verify:ai-navigation` |

## Standard CI-equivalent checks

```bash
npm ci --no-audit --no-fund
node --test src/api/transport.test.mjs src/api/auth-adapter.test.mjs
node scripts/verify-architecture-boundaries.mjs
npm run test:architecture
npm run verify:ai-navigation
npm run verify:repo-hygiene
npm run test:membership
npm run test:workspace
npm run test:invoice-utils
npm run test:global
npm run test:assistant
node --test supabase/functions/_shared/assistant-conversation-parsers.test.mjs
npm run test:nova-action-validation
npm run lint
npm run typecheck
npm run build
VITE_APP_EDITION=unified npm run build
VITE_APP_EDITION=unified npm run verify:build-env
```

## Supabase Edge Function checks

- Use the repository's `Validate Plivex migration branch` workflow for Deno type-checking of Edge Function entrypoints and desktop/mobile browser smoke tests.
- For a function change, inspect `supabase/config.toml`, the exact entrypoint, every imported `_shared` module, handler-level auth and the function invocation caller.
- `sweep-workspace-business-insights` supports two guarded paths: Vault-backed `x-cron-secret` for scheduled all-workspace scans, or a verified Supabase JWT plus active workspace membership for a scoped on-demand scan. Its SQL persistence RPC is service-role-only; feed and acknowledgement RPCs enforce workspace roles.
- For `verify_jwt = false`, verify the handler's HMAC/token/signature/API-key guard; do not infer that the endpoint is public.
- No live Supabase database, production secret, migration, RLS or hosted function deployment is changed by these repository-organization checks.

## AI navigation benchmark

Use docs/architecture/AI-TASK-BENCHMARK.md to evaluate real AI sessions. The benchmark is not represented as a CI result or model score.

## Interpretation

- A successful build does not prove every function path or authorization rule is correct.
- A source-level import map is not a complete runtime call graph; webhooks, schedules, external providers and stored URLs must be audited separately.
- Record skipped checks as skipped. Never describe an unrun or pending check as passed.

## Main Workspace tax gateway

TaxLookup in src/components/workspace/ calls supabase/functions/tax-api-integration/. The invoice and quotation consumers share _shared/tax/api-tax-source-router.mjs. Run `npm run test:tax-vault` on Node 24 and follow the [release gate](../TAX-VAULT-GO-LIVE.md).
