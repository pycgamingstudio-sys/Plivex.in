# Plivex Nova Phase 3 — Business Intelligence and Automation

**Status:** In progress — PR #398 open; initial check set passed  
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
