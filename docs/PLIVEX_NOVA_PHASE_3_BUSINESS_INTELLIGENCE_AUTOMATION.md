# Plivex Nova Phase 3 — Business Intelligence and Automation

**Status:** Implementation and current-head CI verified — PR #398 open; awaiting explicit merge approval  
**Base:** `main` at `fa669e30a63ef5469143517dc43914e564d8c949`  
**Branch:** `feat/nova-phase-3-business-intelligence-automation`  
**Pull request:** [#398](https://github.com/pycgamingstudio-sys/Plivex.in/pull/398)

## Mission

Improve trustworthy business intelligence and scheduled automation without replacing Plivex's React/Vite + Supabase architecture, weakening Main Workspace isolation, mixing currencies, or allowing model output to perform unapproved writes.

## Existing foundations inspected

- `WorkspaceAnalyticsPanel.jsx` already supports saved custom reports, monthly/category/stage grouping, six configurable metrics, sales analytics and a three-month rule-based cash-flow estimate.
- Main Workspace analytics RPCs enforce admin/manager/accountant authorization and keep currencies separate.
- Imported bank statement cash movements are separately summarized by a read-only RPC; they are not a live bank feed or guaranteed current balance.
- Nova's scheduled runner is invoked by Supabase cron, validates a secret header, claims due tasks with row locking, checks the creator's active workspace membership, enforces report-mode role allowlists, logs idempotent runs and pauses unsupported or approval-required tasks.
- Existing scheduled reports covered sales, pending invoices, expenses, low stock and overview. The new work adds due-date aging without presenting gross invoice totals as unpaid balances.

## Open-source evaluation

| Project | License / runtime | Decision for Plivex |
| --- | --- | --- |
| Refine | MIT; TypeScript/React framework | Use resource-context and modular provider patterns selectively. Do not replace the existing custom app with a second CRUD framework. |
| n8n | Sustainable Use License (fair-code), not OSI-approved open source | Do not copy, embed or redistribute it in a commercial SaaS without a separate licensing review. Reuse only general workflow concepts. |
| DuckDB | MIT; C++ analytical database | No Edge dependency now. Revisit only if an evidenced local/offline analytical workload needs an embedded engine. |
| Darts | Apache-2.0; Python forecasting library | Defer Python runtime. Require sufficient history, backtesting and calibration before adopting learned forecasts. |
| DoWhy | MIT; Python causal-inference library | Defer runtime. Causal analysis must declare assumptions, confounders and validation; do not imply causality from correlations. |

Research included each repository's README, root license and representative source. No upstream source was copied and no package was added.

## Delivered implementation slice

### Scheduled overdue invoice report

- New report mode: `overdue_invoices`.
- Prompt classification recognizes overdue, past-due and late invoice report wording; write-intent prompts remain ineligible.
- Hindi matching includes “मियाद पार”.
- Runner reads the due-date field from invoices belonging to the task's Main Workspace.
- Reference date is calculated in the task's configured timezone.
- Draft, paid, cancelled, void, written-off and impossible date rows are excluded.
- Report contains counts for 1–7, 8–30 and over-30-day aging, oldest overdue age, and at most 20 invoice references.
- No money total is shown: invoice gross total is not necessarily the remaining receivable after partial receipts or reconciliation.
- Existing role allowlist, workspace creator membership check, cron secret, claim locking, idempotent run logging and no-write behavior remain in place.
- Shared client-side classifier and both Edge helper copies are updated consistently.

## Verification

- Focused tests added for prompt classification, date validation, aging buckets, excluded statuses/drafts and Edge-helper parity.
- CI, TypeScript/Deno checks, global regression suite, assistant suite, migration validation, CodeQL and PR preview must pass before merge.
- No live cron task was triggered and no production data was changed.
- No database migration or schema change is included.

## Deferred work / guardrails

- Add overdue receivable amounts only after using the canonical payment/reconciliation ledger to calculate true outstanding balances.
- Add trend forecasts only with adequate historical observations, backtesting, uncertainty bands and explicit separation from actual bank movements.
- Keep any future workflow action allowlisted, bounded, idempotent, role-checked and subject to human confirmation for consequential writes.
- Do not execute arbitrary user-authored workflows or arbitrary n8n-like nodes.
- Consider causal analysis only with a declared causal graph and explicit identification assumptions; observational correlation alone is not a causal claim.


## Follow-up audit — 2026-12-10

- Confirmed the Phase 3 branch is 15 commits ahead of the current `main` baseline with no behind commits; the full changed-file list includes scheduled reporting helpers, runner, tests, architecture and progress docs.
- Rechecked the overdue-report path across the runner and both helper copies: admin/manager/accountant role gate, workspace creator membership, cron-secret authentication, row-locked claim RPC, workspace filter, due-date ordering, task-timezone reference date, bounded invoice references and no gross-total claim.
- Corrected boolean low-stock flag handling in the existing business analytics helper and added a regression test. Numeric per-item thresholds and the documented default threshold of 5 are preserved.
- Reviewed current external license/runtime constraints. No direct dependency or upstream code was added. The existing three-month cash-flow estimate remains a rule-based estimate; a learned forecast is deferred until a sufficient historical dataset, backtest and calibration evidence exist.
- Previous PR checks passed on `40ed14fb0546233f4b514df4a7a43366ff3c6bda`; checks must rerun on the new head after these follow-up commits. No live cron, database write, merge or production deployment.


## Follow-up hardening — 2026-12-10

- Replaced locale-rendered `en-CA` date formatting in the scheduled runner with a shared `novaDateOnlyInTimezone` helper built from `Intl.DateTimeFormat.formatToParts`. This avoids depending on locale display ordering when producing the task-local ISO date used for overdue aging.
- Normalized invoice statuses by converting whitespace and hyphens to underscores before exclusion, so both `written_off`, `written-off` and `Written Off` are excluded. The shared helper and runner-local helper copies remain synchronized.
- Added regression tests for Asia/Kolkata/UTC/America-Los-Angeles date boundaries and written-off status variants.
- During source review, caught and corrected an over-escaped whitespace regular expression before finalizing the branch. The checked-in expression is now `/[\\s-]+/g` in the JS source (whitespace or hyphen).
- No dependencies, migrations, secrets, production data or live scheduled tasks changed.
- Latest implementation commits: `816574364feaf025c97987b0b4e987d4ddde6db1`, `e2252e96a95560caa657dbc10bfc7ef4e161a7c0`, `7e7253ff6a58c8e0fcad2522e6f32b0dd6fdfe25`, `59935f71c42861cacb3085ba98d0c24867efed8c`, `4fdab5a1545ca1c208639d7482abc24d3b6f27da`, `420cd962ac86301219849a0b454862307c3d9bbf`, `9d3a0c846443df7670452169dc0638a413ebb0ac`, `de192e68fa47e7917dae508e67d51253add20559`.
- Updated-head tests and CI are still pending; the previous successful check set applies only to the earlier commit `40ed14fb0546233f4b514df4a7a43366ff3c6bda`.


## Final verification — 2026-12-10

- Verified current PR head `8296b6df05292a7fd554f1e0aa276b6a1715e62d`.
- CI run `48513922855`: success. Assistant/global regression suites, lint, typecheck, standard build, unified build, architecture/navigation checks and mocked public/authenticated browser smoke completed successfully.
- Global Foundation CI `48513923095`: success, including disposable migration replay and isolation checks.
- Migration validation `48513922868`: success, including Deno/Edge entrypoint type checks, lint, build and desktop/mobile browser smoke.
- CodeQL `48513922891`: success.
- Cloudflare isolated PR preview `48513923466`: success; this is a dedicated preview Worker, not production.
- Netlify deploy-preview status: success. Production Cloudflare Worker was not deployed.
- No live scheduled-task execution, production database write, SQL migration, secret/provider change or merge was performed.
- Phase 3 implementation is complete for the agreed safe scope. Learned forecasting remains intentionally deferred until enough historical observations exist for backtesting/calibration; the existing three-month estimate remains explicitly rule-based. Causal analysis remains deferred until defensible assumptions can be declared. PR #398 is ready for review and awaits explicit merge approval.


## Final PR-head verification — 2026-12-10

- Final PR #398 head: `a9ca0ed40ccded0f5262401c8896d43ce3948671`.
- Fresh checks on this exact head all passed: CI `48514378970`; Global Foundation CI `48514379153`; migration validation `48514378956`; CodeQL `48514378955`; isolated Cloudflare PR preview `48514379108`; Netlify deploy-preview status success.
- CI verified assistant/global suites, lint, TypeScript, standard/unified builds, architecture/navigation checks and mocked browser workflows. Global Foundation CI verified disposable migration replay/isolation. Migration validation verified Deno Edge entrypoint types, lint/build and desktop/mobile browser smoke. Security analysis and dedicated Cloudflare preview succeeded.
- PR #398 remains open and mergeable. No merge or production deployment; Cloudflare preview is isolated and is not production.
- No live cron execution, production database write, SQL migration, secret/provider change.
- Phase 3 safe-scope delivery is complete. Learned forecasting and causal inference remain deferred pending sufficient historical data, backtesting/calibration and defensible assumptions; the current three-month cash-flow estimate remains rule-based.
