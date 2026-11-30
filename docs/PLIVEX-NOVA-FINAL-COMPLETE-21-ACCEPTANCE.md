# Plivex Nova — Final Complete 21-item acceptance ledger

This is the single source of truth for the 21-item Nova completion target. A merged PR, a passing unit test, or a deployed function alone is not acceptance. Each item is PASS only after implementation, integration, automated tests, and the relevant runtime/operational evidence are attached.

## Acceptance rules

- **PASS**: all applicable implementation, integration, automated and live/operational checks are evidenced.
- **PARTIAL**: code or tests exist, but at least one required acceptance gate is missing.
- **BLOCKED**: acceptance requires an external provider, customer credentials, a qualified reviewer, or a production operation that has not been authorized.
- Do not promote tax rules, execute a production restore, send real customer messages, charge money, or weaken access controls merely to make a test pass.
- Main Workspace is the single workspace concept. Country-specific behavior comes from the authenticated workspace country. Preserve IN, US, GB, AE, CA, AU and SG.
- This ledger is a tracker, not evidence by itself. Attach CI run, test name, migration version, function version, sanitized logs or reviewer record for every PASS.

## 21-item tracker

| # | Original item | Required acceptance evidence | Current state |
|---:|---|---|---|
| 1 | #9 Latency and TTFT | Authenticated streaming and JSON compatibility; p50/p95 by request class from a representative production window; timeout/fallback tests; SLO alert delivery evidence | PARTIAL — metric table exists with 3 samples (2026-11-29); not enough for representative p50/p95; alert logs are not external notifications |
| 2 | #13 Profit and cash flow | Currency-separated profit/cash-flow calculations reconciled to invoice, expense and actual cash movements; seeded integration tests | PARTIAL — PR #284's isolated SQL integration test verifies invoice-time cost immutability, missing-cost handling, currency separation, estimated gross profit and supplier-payables-aware cashflow; migration `20261130064325` is applied and assistant-chat v101 is active. Production has 7 invoice lines but 0 cost snapshots; historical costs are intentionally not backfilled, so live-workspace reconciliation remains pending |
| 3 | #14 Receivables and expenses | Outstanding/overdue and expense totals reconcile to workspace records; excludes draft/void/cancelled; currency-safe tests | PARTIAL — PR #284's isolated SQL integration test verifies GBP receivables (11,000 outstanding / 8,000 overdue), expense totals (1,500), draft exclusion and USD/GBP separation; production live-workspace reconciliation is not evidenced |
| 4 | #15 Inventory and sales insights | Low stock, unit-safe totals, stock movement and sales trends reconcile to inventory and invoice records | PARTIAL — PR #284's isolated SQL integration test verifies sales totals, low-stock threshold, expired/expiring batches, stock movements, warehouse counts and cross-workspace denial; production live-workspace reconciliation is not evidenced |
| 5 | #17 Clarification and conversation continuity | Multi-turn Hindi/Hinglish/English scenarios, missing-field clarification, pronoun/follow-up context, no premature writes | PARTIAL — routing/context tests exist, including a 1,200-variation intent corpus and 1,000 generated compound requests; actual model-response and multi-turn live acceptance not evidenced |
| 6 | #19 Clients, suppliers and products | Create/update/list flows, validation, idempotency, authorization, refresh and post-write readback | PARTIAL — 27 allow-listed write actions each have a server confirmation executor and registry coverage; authenticated create/update/readback acceptance incomplete |
| 7 | #20 Stock receiving and adjustments | Goods receipt, adjustment, transfer, stock ledger and duplicate-request tests; exactly-once effects | PARTIAL — server validators/idempotency tests exist; full UI-to-DB live acceptance incomplete |
| 8 | #22 Invoices and quotations | Draft, edit, quote, conversion and finalization flows; tax resolution from workspace country; explicit confirmation | PARTIAL — invoice/quotation flows exist, but tax invoice issuance is GB-only; US/AE/CA/AU/SG have commercial no-tax issuance, not verified tax issuance. Production `global-invoices` v16 and `global-quotations` v10 now fail closed unless exact `ALLOW_DRAFT_TAX_RULES=true`; flag value was not read or changed |
| 9 | #23 Purchase orders and bills | PO create/update, receipt, bill, supplier link, inventory effect, duplicate prevention and audit trail | PARTIAL — code/migrations and analytics exist; authenticated workflow acceptance incomplete |
| 10 | #24 Payments and reminders | Payment direction/status, partial payment, reminders, idempotency and no false settlement claims | PARTIAL — action/validation tests exist; real provider/payment acceptance not evidenced |
| 11 | #25 Staff, branches and permissions | Owner/admin/manager/accountant/staff role matrix, branch scoping, approvals and denied cross-tenant actions | PARTIAL — permission/approval code exists; complete role-by-role live matrix pending |
| 12 | #27 Documents, screenshots and images | MIME/signature validation, size limits, private storage, OCR handoff, no trust in uploaded payment screenshots | PARTIAL — PR #285 tests MIME/signature and 4 MB limits, private on-demand bucket creation, rejection of public buckets, and no public/signed URL exposure; disposable SQL tests now cover bounded retries, terminal failure, successful extraction completion and stale-lease recovery. No authenticated customer OCR job has been processed |
| 13 | #28 Voice input and output | Hindi/Hinglish/English transcription, confirmation semantics, playback/error behavior, mobile browser tests | PARTIAL — speech code/tests exist; end-to-end device/provider acceptance pending |
| 14 | #29 OCR and bill extraction | Real OCR provider execution, field extraction confidence, correction flow, duplicate detection and source-file retention | PARTIAL — Gemini extraction, bounded retry, private on-demand bucket creation and mandatory human review are implemented; disposable worker lifecycle tests pass, but production has zero OCR jobs and no provider-backed customer run |
| 15 | #32 Automation, integrations and recovery | Retry/idempotency, webhook signature, scheduled execution, recovery and provider outage scenarios | PARTIAL — integration foundations exist; live integration/recovery acceptance pending |
| 16 | #33 RLS and tenant isolation | Cross-workspace owner/member/anonymous tests; RLS and grants audit; SECURITY DEFINER body review | PARTIAL — production audit: 142/142 public/global tables have RLS; 74 authenticated-callable SECURITY DEFINER functions all use auth.uid() and fixed search_path; zero are anon-callable. Disposable two-workspace integration tests verify A/B row isolation, anon denial, India-profile separation, helper membership boundaries and no direct membership provisioning; remaining public Main Workspace modules still need role-by-role negative coverage |
| 17 | #34 Security regression | Negative authorization tests, input validation, secrets scan, dependency/build checks and advisor remediation | PARTIAL — regression tests and CI exist; no anon-callable SECURITY DEFINER or RLS-disabled tables found; leaked-password protection remains disabled and role-by-role negative tests are not fully evidenced |
| 18 | #36 Monitoring and alerts | Privacy-minimized durable metrics, dashboards, thresholds, alert routing and test notification | PARTIAL — PR #286 adds durable privacy-minimized SLO breach events; production table is RLS-enabled and service-role-only, and assistant-chat v102 persists alerts from both streaming and non-streaming paths. No authenticated post-v102 sample or external notification delivery evidence |
| 19 | #37 Backup, restore and rollback | Backup entitlement/retention evidence; isolated restore drill; migration replay; rollback and recovery timing | BLOCKED — runbook exists; no isolated restore drill evidence |
| 20 | #38 Usage limits and cost controls | Authenticated quotas, fail-closed behavior, plan limits, per-provider/model cost tracking and quota tests | PARTIAL — 15/min and 120/hour workspace-member quotas exist; provider spend/plan entitlement reconciliation incomplete |
| 21 | #39 Seven-country tax and currency | Effective-dated country/jurisdiction rules, official source review, tax component tests, invoice/quote integration and currency checkout tests | BLOCKED — production has 88 draft rules (IN 8, US 53, GB 3, AE 2, CA 18, AU 2, SG 2); none is verified |

## Evidence snapshot — 2026-11-30

- Main branch at start of this ledger: `a18c50f143e3b7fcb4ae37f92dd9c41282902449`.
- PR #277 is merged, but its own description explicitly says it does not claim all 21 items complete.
- PR #281 merged the acceptance ledger and CI validator. PR #283 merged the fail-closed draft-tax policy fix. PR #284 merged invoice-time product cost snapshots, estimated gross-profit analytics, supplier-payables-aware cashflow, and Nova context wiring. PR #285 merged private OCR storage and lifecycle acceptance tests. PR #286 merged durable SLO alert persistence.
- PR #284 CI passed ledger validation, 622 Global tests, 262 assistant tests, lint, typecheck, both production and unified builds, disposable migration replay and isolated Global security tests.
- PR #285 CI passed the 622 Global test suite, desktop/mobile browser smoke tests, disposable migration replay and isolated Global security tests; OCR retry/complete/stale-lease lifecycle SQL and private-bucket source contract tests passed.
- PR #286 CI passed assistant tests, Global tests, typecheck/lint/build, disposable migration replay, isolated Global security tests and browser smoke tests.
- Production migration `global_invoice_cost_snapshots_and_profit_analytics` is applied as version `20261130064325`; both cost-snapshot triggers are enabled; analytics RPC contains gross-profit and payables fields; existing historical invoice items remain unbackfilled (0 cost snapshots).
- Production migration `nova_durable_slo_alert_events` is applied as version `20261130071111`; table has RLS enabled, no anon/authenticated SELECT access, and service_role INSERT access. No alert delivery integration is configured.
- Production `assistant-chat` is ACTIVE version 102, `verify_jwt=true`, 41 files; deployed entrypoint contains gross-profit/payables-aware cashflow context and durable SLO alert persistence in both streaming and non-streaming paths.
- Production `global-invoices` is ACTIVE version 16 and `global-quotations` is ACTIVE version 10; both have `verify_jwt=true`, include the shared draft-tax policy, and require exact `ALLOW_DRAFT_TAX_RULES=true` to use draft rows. The setting was not read or changed. With all 88 rules still draft, tax calculation/issuance remains blocked unless that test-only flag is explicitly enabled or rules are professionally verified.
- PR #278 and #280 implement and test AI provider/model circuit breakers. Their state is isolate-local, not distributed health state.
- PR #284's `supabase/tests/global-nova-analytics.integration.sql` asserts cost snapshot immutability, profit coverage, receivables, expenses, inventory, sales, purchasing/payables, cashflow, and cross-workspace/employee denial on synthetic disposable fixtures; it does not mutate customer records.
- Production `public.nova_request_metrics` exists and contained 3 rows from 2026-11-29 10:18:49Z through 10:19:32Z when queried. All three logged requests were HTTP 503, class/provider/model `unknown`, and had no TTFT sample; they predate the version-100 reliability deployment and are not a post-deploy acceptance sample. No authenticated post-version-102 request was available for live SLO acceptance.
- Production `public.global_workspace_nova_analytics(uuid,integer)` exists and is executable by authenticated; its body checks active workspace membership and permits owner/admin/manager/accountant roles.
- Production tax-rule status query returned 88 draft rules and zero verified rules. The Global invoice capability contract currently reports tax-invoice issuance only for GB; commercial invoice issuance covers US, GB, AE, CA, AU and SG. This is not seven-country tax-invoice readiness. Source domains are `cbic-gst.gov.in` (IN), `taxadmin.org` (US), `gov.uk` (GB), `tax.gov.ae` (AE), `canada.ca` (CA), `ato.gov.au` (AU), and `iras.gov.sg` (SG); source presence is not legal approval. Canada has 14 jurisdiction IDs including federal `CA`; US has 52 jurisdiction IDs including `US` and `DC`.
- A fresh production catalog query found 142/142 tables in `public` and `global` have RLS enabled; 74 authenticated-callable `SECURITY DEFINER` functions all reference `auth.uid()`, all have a fixed `search_path`, and none are executable by `anon`. A closer review of helper-guarded analytics/quotation/approval functions found explicit workspace membership or permission helper checks. Supabase advisor still reports generic authenticated-callable `SECURITY DEFINER` warnings and leaked-password protection disabled. The generic warnings are not proof of an exploit; do not blanket-revoke functions without checking callers and authorization bodies.
- Production `main-workspace-ocr` bucket was not found and `document_ocr_jobs` contains zero jobs; no authenticated file upload/provider run has been executed.
- A production restore was not attempted. No destructive production operation is authorized by this ledger.

## Completion record

Record each item here only when its gates pass:

| Item | CI / test evidence | Runtime / operational evidence | Reviewer | Final state |
|---:|---|---|---|---|
| 1–21 | Pending | Pending | Pending | Not complete |

## Final release gate

The 21-item target is complete only when all 21 rows are PASS, all required migrations are confirmed applied, deployed Edge Function versions match the reviewed source, authenticated Main Workspace workflows pass, and all external/manual gates are explicitly recorded. No claim of zero defects or guaranteed uptime is implied.
