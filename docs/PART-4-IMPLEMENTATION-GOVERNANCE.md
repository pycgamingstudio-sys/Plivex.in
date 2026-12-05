# Part 4 — Implementation and Migration Governance

**Repository:** `pycgamingstudio-sys/Plivex.in`  
**Candidate:** `44d773abc78d000bd8f732dd4812eba172348c2f`  
**Date:** 30 November 2026. **Scope:** Sections 16–20; Nova/AI excluded.  
**Workspace:** Main Workspace only; preserve India, USA, UK, UAE, Canada, Australia and Singapore.

## 1. Baseline inventory

### Repository candidate

- 1,072 tracked file paths; 237 test files; 11 GitHub Actions workflows.
- Route source of truth: `src/App.jsx`.
- Workspace feature gating: `src/lib/workspaceFeatures` and `WorkspaceFeatureGate` in `src/App.jsx`.
- `GlobalFeatureGate` currently passes children through; it is not an authorization boundary. Server-side authorization and database RLS remain authoritative.
- Browser smoke suite: `tests/e2e/website-smoke.spec.mjs`; browser execution is configured in `.github/workflows/validate-migration-branch.yml`.
- Provider integration code and identifiers are immutable for this scope. No provider ID, secret, plan price, Paddle product/price ID, subscription or customer entitlement was changed.

### Live Supabase read-only inventory

| Catalog | Observed |
|---|---:|
| Base tables in public/global | 145 |
| Functions in public/global | 227 |
| Policies in public/global | 166 |
| Migration ledger entries | 169 |
| Latest live migration | `20261130114319` |

The candidate contains later migrations than the live ledger. Candidate Part 1–4 migrations remain unmerged and were not applied to production.

### Security advisor findings — open

Live Supabase security advisors returned:
- 73 warnings for SECURITY DEFINER functions executable by `authenticated`.
- 18 RLS-enabled tables with no policies.
- 1 warning: leaked-password protection disabled in Supabase Auth.

A read-only catalog inventory found 75 authenticated-callable SECURITY DEFINER functions in public/global and none executable by `anon` in that selected inventory. A broader scan including helper overloads returned 77; the advisor's 73, the 75-function inventory and broader 77 scan use different catalog scopes.

The 18 policy-less relations were individually checked: anon and authenticated have no table privileges across SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER; service_role retains SELECT. A candidate migration adds explicit deny-all RLS policies and revokes accidental API-role grants without changing service_role access. Static catalog review found all authenticated-callable SECURITY DEFINER functions bind to auth.uid() and pin search_path; workspace-bearing functions use permission helpers, role checks, membership/profile scope checks or an explicitly caller-bound delegating wrapper. This static scan is not a semantic security certification; object ownership and role intent still require human review. Leaked-password protection remains a hosted Auth setting requiring controlled configuration and login regression tests.

## 2. Requirement-to-evidence ownership

| Area | Source of truth | Required acceptance evidence |
|---|---|---|
| Routes/navigation | `src/App.jsx`, `HomeGate`, navigation tests | Desktop/mobile browser run with role-specific access assertions |
| Workspace entitlements | `src/lib/workspaceFeatures`, server entitlement resolver | Workspace-scoped allow/deny tests; no client-only authorization |
| Database schema | `supabase/migrations`, live migration ledger | Ordered disposable replay, before/after counts, integrity checks |
| RLS/privileges | SQL migrations, `pg_policies`, Supabase advisors | Table-by-table grants, policies and SECURITY DEFINER review |
| Edge Functions | `supabase/functions/**/index.ts` | Deno type-check, auth/authorization, timeout/retry/idempotency tests |
| Provider integrations | Edge Function adapters and Supabase secrets | Sandbox evidence and provider-side webhook/order correlation |
| Commercial identifiers | Existing provider products/prices and subscription records | Read-only before/after snapshot; no ID/price mutation without separate approval |
| Production release | GitHub main, Cloudflare workflow, Supabase migration history | Exact deployed SHA, migration ledger, smoke tests and reviewer sign-off |

## 3. Safe delivery sequence

1. Capture branch SHA, production deployment identifier, migration ledger, Edge Function versions and provider identifier inventory.
2. Map each requirement to existing code, gap, owner, migration, tests and acceptance evidence.
3. Prefer additive schema changes. Backfills must be bounded, resumable and checkpointed; record source/target row counts and financial totals.
4. Deploy backward-compatible server behavior before enabling frontend paths.
5. Roll out by internal workspace → controlled pilot → broad rollout. Client-side gates are presentation only; enforce access server-side and in the database.
6. Monitor authorization failures, idempotency conflicts, ledger imbalance, stock drift, webhook lag and provider failures. Automatic disable requires an explicit, tested threshold and rollback action.
7. Remove legacy paths only after usage telemetry, data parity, rollback window and owner approval.

## 4. Migration safety gate

A production migration is blocked unless the release record contains:
- Backup timestamp, retention window and verified isolated restore result.
- Schema/data impact report, duplicate/orphan scan and foreign-key impact.
- Dry-run output with before/after row counts and financial control totals.
- Idempotency proof and resumable checkpoint design for large backfills.
- Explicit forward-repair or rollback plan, including post-deploy writes.
- Product and technical owner approval.
- Post-deployment smoke test and evidence bundle.

The Part 4 security migration is candidate-only and has not been applied to the live database. Disposable PostgreSQL replay does not authorize production DDL.

## 5. Required test layers

| Layer | Required coverage | Candidate evidence / gap |
|---|---|---|
| Unit | Tax, rounding, permissions, entitlement, state transitions | Node regression suites in `src/global/tests` |
| Database | Constraints, RLS, triggers, atomicity, uniqueness | SQL integration suites under `supabase/tests` |
| Integration | Edge Functions, webhooks, storage, imports, provider adapters | Deno contract tests and disposable DB suites |
| End-to-end | Real UI flows for primary roles and seven countries | Playwright smoke suite exists; full role/country E2E remains open |
| Negative | Cross-workspace, stale approval, duplicate webhook, replay, invalid tax, closed period, unauthorized export | Extend negative SQL and handler fixtures per workstream |
| Concurrency | Numbering, stock reservation, allocations, bank matching, usage metering | Deterministic parallel-session tests remain where absent |
| Recovery | Provider timeout, network loss, worker crash, duplicate delivery, partial batch | Retry/idempotency/replay foundations exist; failure-injection coverage remains |
| Regression | Existing customer data and supported workflows | Seven-country regression suites exist; production dataset parity is not certified |

## 6. Universal definition of done

A feature may be marked **Automated tests passed** only after implementation and relevant positive, negative and regression tests pass on the exact candidate SHA. **Production verified** additionally requires:
1. The candidate is merged and the exact SHA is deployed to the target environment.
2. Required migration is present in the production ledger.
3. Role-based UI/API smoke tests pass in that deployed environment.
4. Financial/inventory invariants and failure recovery checks pass.
5. Commit/PR, migration, test run, environment, timestamp and reviewer are recorded.

Green CI on an unmerged branch is not production verification. A deployed screen is not proof that its financial workflow is correct.

## 7. Release controls and deferrals

- No production migration, production deployment, branch-protection change or live provider activation was performed.
- No existing plan price, Paddle ID, subscription, customer entitlement or checkout currency was changed.
- Paid-plan sandbox purchases and seven-country checkout verification remain deferred until the complete website is ready, as requested.
- The 88 baseline tax rules previously verified by the owner are not relabelled unverified. Legal approval of draft rules and live statutory-provider certification are separate gates.
- No separate Global Workspace is introduced. The `global` schema is a technical database namespace, not another workspace.
- The candidate migration hardens the 18 service-only relations; hosted Auth leaked-password protection and the post-deployment advisor recheck remain release gates.

## 8. Tracker

See [PART-4-MASTER-DELIVERY-TRACKER.md](./PART-4-MASTER-DELIVERY-TRACKER.md). CI validates all 52 unique rows, allowed statuses, evidence notes and unsupported Production verified claims.

## Grandfathered contract review

A service operator can run the following read-only query after the candidate migrations are applied to the review environment. Compare the listed plan versions and flags with approved customer contracts before changing a subscription.

```sql
select public.main_workspace_review_grandfathering('<workspace-id>');
```

The report identifies scheduled, active, expired and overlapping contracts. It lists retired plans with no contract link and flags workspace, plan version, currency and recorded price mismatches on linked subscriptions. Contract grants and subscription charges are independent of the report.
