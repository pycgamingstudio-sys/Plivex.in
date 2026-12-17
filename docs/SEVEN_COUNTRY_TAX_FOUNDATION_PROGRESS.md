# Seven-Country Tax Foundation — Progress Record

**Issue:** [#449](https://github.com/pycgamingstudio-sys/Plivex.in/issues/449)  
**Tracking issue:** [#449](https://github.com/pycgamingstudio-sys/Plivex.in/issues/449)  
**Part 1 PR:** [#450](https://github.com/pycgamingstudio-sys/Plivex.in/pull/450)  
**Part 2 PR:** [#455](https://github.com/pycgamingstudio-sys/Plivex.in/pull/455)  
**Part 3 branch:** `feat/part3-tax-integration-release-readiness`  
**Part 1 verified commit:** `6c4f944b44db8f3f722e73263b74db0fb94616e7`  
**Part 2 verified code commit:** `7565b3e7fa1a1d2c692d449f2c277daa86e88c8a`  
**Status:** Parts 1 and 2 source and required checks are complete. PR #450 and PR #455 remain Draft/unmerged and are not live. Part 3 has not started.

## Scope boundary

This work is only invoice + quotation tax for IN, US, GB, AE, CA, AU and SG. UAE HR & Payroll remains a separate five-part project; PR #446 and its branch have not been changed.

## Reused existing Plivex tax work — do not rebuild

- **PR #441 (merged):** documented TaxAutomator ZIP/effective-date request contract and tests.
- **PR #442 (merged):** shared API-first router, workspace-isolated cache vault, 30-day refresh lifecycle, quota/incident handling, TaxAutomator (US), Avatcado (GB/AU), Canada Sales Taxes API v3 (CA), and internal routing for IN/AE/SG.
- **PR #443 (merged):** US invoice confirmation gates for city, county, nexus, product taxability and collection obligation.
- **PR #444 (merged):** server-side atomic invoice issuance boundary, immutable snapshots, provenance and reconciliation checks.
- **PR #368 (merged):** official tax-source watch across the seven countries; source changes create review candidates and do not auto-publish rates.
- **PR #379 (merged):** seven-country regression monitor and explicit degraded country capability reporting.
- **Existing India GST path:** keep the current GST slab, intra/inter-state split, HSN/SAC and UQC handling. The separate `india-gst-rule-engine.js` is not wired into the canonical save-invoice flow and has no published HSN/SAC rule pack; do not pretend it is active or replace the established GST path.

Part 1 reuses these merged implementations. The current branch only adds the remaining shared treatment, quotation input, cache-fallback and snapshot-safeguard changes; it is not a replacement tax engine.

## Implemented on the Part 1 branch

- Expired provider-cache entries are no longer used as fallback tax data.
- A provider outage can use only a fresh cache entry matching the exact workspace, provider and normalized request. Stale provider-cache responses fail closed.
- Provider failures, malformed responses, invalid rates and out-of-effective-period rates fail closed rather than silently using an unrelated database baseline.
- Provider responses retain source-updated timestamps and effective-date windows in invoice/quotation tax snapshots.
- US ZIP-level TaxAutomator rates are explicitly marked as estimates and are not marked independently verified.
- Quotation calculations use the existing provider route for GB/AU/CA and now also accept the TaxAutomator US ZIP-level estimate when destination city/county/ZIP plus nexus, product-taxability and collection-obligation confirmations are present. US quotations are explicitly labelled `baseline_estimate`; this is not full city/county/special-district determination. IN/AE/SG remain on their internal/database routes.
- Quotation tax calculation requires an explicit product/service tax-category confirmation for non-India countries.
- Shipping taxability is an explicit choice when shipping is non-zero. Taxable shipping is included in the taxable base; non-taxable shipping is added after tax. The selected treatment is persisted in the snapshot.
- The quotation UI exposes only the currently source-backed narrow category set. Reverse-charge quotations are blocked because the quotation estimate path does not yet calculate recipient-side tax separately.
- The shared, source-controlled treatment registry is now consumed by both frontend and Edge Function code. Main invoice rules can resolve selected GB/AE/AU/SG special treatments, including exempt, GST-free, out-of-scope and supported reverse-charge categories.
- Invoice UI now collects country-specific reverse-charge evidence for supported GB/AE categories and displays recipient-side tax separately from the seller's payable total.
- Regression tests were added/updated for cache expiry, fresh matching-cache fallback, provider date windows, treatment/category confirmation, US ZIP estimate gating and destination snapshot, taxable shipping and special treatment mappings.

## Read-only production audit

The current production `global.tax_rule_versions` table contains 88 rows. Every row's first component is marked `baselineOnly=true`:

| Country | Rows | Jurisdictions | Current treatment records |
|---|---:|---:|---|
| India (IN) | 8 | 1 | standard, reduced, zero-rated |
| USA (US) | 53 | 52 | standard, exempt |
| UK (GB) | 3 | 1 | standard, reduced, zero-rated |
| UAE (AE) | 2 | 1 | standard, zero-rated |
| Canada (CA) | 18 | 14 | standard |
| Australia (AU) | 2 | 1 | standard, zero-rated |
| Singapore (SG) | 2 | 1 | standard, zero-rated |

The 53 US rows are not a verified full state/city/county/special-district tax catalogue. The deployed TaxAutomator route is ZIP-level estimation and cannot independently determine nexus, product taxability, exemptions or remittance. The 18 Canadian rows are baseline-only and the current Canada Sales Tax API dataset is not an authoritative, independently verified product/jurisdiction tax source.

## Owner-approved provider capability boundary

The owner has explicitly accepted using each selected provider's available response granularity: no additional street-by-street or every-city lookup layer is required.

- **USA:** use the existing TaxAutomator ZIP-level estimate. It remains labelled `baseline_estimate`; city/county/special-district determination is not claimed. Existing seller collection-duty, nexus and product-taxability confirmations remain required.
- **Canada:** use the existing Canada Sales Taxes API v3 response and the current province/territory mapping. Provider/baseline-only components remain disclosed as estimates; do not fabricate additional rates.
- **UK and Australia:** retain the existing Avatcado API route and its returned effective-dated rates.
- **India:** preserve the existing GST invoice path, including intra/inter-state handling and existing HSN/SAC/UQC inputs. Do not replace it with the unconnected standalone rule engine.
- **UAE and Singapore:** retain Plivex's existing internal/database tax path and the currently source-backed special treatments.
- **Registration:** registration data is business-supplied and optional at the generic form level. An unregistered workspace can use the commercial-invoice/no-tax path where it is not required to collect tax; tax applicability and required registration remain transaction/jurisdiction decisions, not a universal VAT-number field.
- **Tax calculation:** discount, taxable shipping, minor-unit rounding and treatment components are calculated server-side and captured in the immutable tax snapshot. Frontend amounts remain previews.
- **Cache and fallback:** the existing workspace-isolated 30-day cache is reused. Only a fresh matching request may be used during provider outage; stale, mismatched or malformed provider data fails closed.

These are explicit capability boundaries, not claims that the provider datasets are exhaustive tax-law databases. The application must keep estimates visibly distinct from independently verified final tax. The owner has accepted this provider-supported level for Part 1.

## PART 2 — Unified invoice + quotation Tax Summary confirmation

Implemented and verified on the Part 2 branch:

- Added a **Calculate Tax Summary** step that resolves tax through the existing server-side country API/internal engine and workspace-isolated 30-day cache. The server result powers the visible summary.
- Added an explicit **Confirm Tax Summary & Issue Invoice** action. It is enabled only while the confirmed inputs still match the current server preview and the user has completed the required tax/no-tax attestation.
- The confirmation calls the existing canonical `save-invoice` Edge Function, which re-resolves tax server-side and uses the existing atomic, idempotent tax/commercial invoice RPC. A failed resolution leaves the document as a draft.
- Removed automatic issuance from download/share actions. Those actions preserve draft status until explicit Tax Summary confirmation; an already-issued invoice reuses the existing issuance key and server result.
- After successful issuance, the UI uses the persisted server invoice tax snapshot for the final preview/PDF instead of relying on the editable client preview.
- Added an explicit **Confirm Tax Summary & Save Quotation** action. It re-resolves tax through the existing country API/internal engine and persists the finalized quotation, tax snapshot, customer email, lines, shipping/discount context and document details server-side.
- Quotation confirmation uses a workspace-scoped unique confirmation key plus a canonical fingerprint. Safe retries return the same quotation; changed payloads cannot reuse the same key.
- Quotation confirmation does not create or issue an invoice. Conversion remains a separate, explicit user action.
- Persisted tax context is restored from the saved quotation so later quotation-to-invoice conversion retains destination/treatment and the exact discount/shipping amount. Quotation PDFs show the provider estimate disclosure.
- Added migration `20261216000100_main_workspace_quotation_tax_confirmation.sql` and regression contract tests.

## Parts 1 and 2 — source verification

- **Part 1 source:** commit `6c4f944b44db8f3f722e73263b74db0fb94616e7`; branch head `7ddc899cb7b1b7fce976ee474dae007d01a62d5a`; PR #450 remains Draft and unmerged.
- **Part 2 source:** code commit `7565b3e7fa1a1d2c692d449f2c277daa86e88c8a`; latest branch head `8349dfcb939bd581d23e10fae2916b618e4ac5ac`; PR #455 remains Draft and unmerged.
- Both latest branch heads have successful CI, Global Foundation CI, migration-branch validation, CodeQL and isolated Cloudflare PR-preview workflow runs. The Part 2 CI E2E workflow reported 96 passing tests.
- No production migration, Edge Function deployment, merge, production data change or provider-secret change has been performed.

## PART 3 — integration, security, verification and release readiness

**Status: in progress.** Work began on `feat/part3-tax-integration-release-readiness`, based on the verified Part 2 head `8349dfcb939bd581d23e10fae2916b618e4ac5ac`.

### Production baseline — read-only evidence (refreshed 2026-12-17)

- Production Supabase project is active and healthy.
- Production Edge Functions: `save-invoice` v41; `workspace-quotation-tax` v7; `set-invoice-reminder` v32; `confirm-payment-reminder` v29; `sweep-invoice-reminders` v30.
- Production `workspace-quotation-tax` v7 still accepts only `action: "calculate"`; it does not contain Part 2's `confirm` action.
- Production `save-invoice` v41 source does not exactly match the Part 2 branch source.
- Production does not have a deployed `record-invoice-payment` Edge Function.
- Production migration ledger does **not** contain `20261216000100_main_workspace_quotation_tax_confirmation` or `20261216000200_main_workspace_invoice_payment_ledger`.
- Production `public.quotations` is missing `client_email`, `notes`, `terms`, `bank`, `signature`, `design`, and `tax_confirmation_key`.
- Production `public.invoices` is missing `amount_paid_minor`; production has no `public.invoice_payments` table. The legacy `global.*` payment ledger is not a substitute for the Main Workspace table.
- RLS is enabled on production `public.quotations` and `public.invoices`. The current quotation policy permits `admin`, `manager`, and `employee`; Part 3's quotation function now writes through the authenticated workspace client and respects that policy.
- This is a source/deployment parity finding, not permission to deploy. Production schema and functions remain unchanged until a separately approved release.

### Seven-country provider capability matrix

| Country | Calculation path | Verified scope / limitation |
|---|---|---|
| India (IN) | Existing India GST path | Preserved; no replacement with the international API router. |
| United States (US) | TaxAutomator API | ZIP-level estimate only. It does not independently determine full city/county/special-district tax or product taxability; nexus, collection obligation and product-taxability confirmations remain required. |
| United Kingdom (GB) | Avatcado API | Provider-supported standard-rate response; do not infer unsupported special/local treatment. |
| United Arab Emirates (AE) | Existing Plivex internal tax engine | Internal VAT path; no new provider introduced. |
| Canada (CA) | Canada Sales Taxes API v3 | Baseline-only province/territory components; not represented as independently verified complete local tax determination. |
| Australia (AU) | Avatcado API | Provider-supported standard-rate response; do not infer unsupported special/local treatment. |
| Singapore (SG) | Existing Plivex internal tax engine | Internal GST path; no new provider introduced. |

- API-first cache remains workspace-isolated with the existing 30-day refresh lifecycle; Part 3 does not create a second cache.
- The provider response is used within its declared scope. No street-level precision or unsupported jurisdictional coverage is invented.
- VAT/GST registration validation remains country- and legal-obligation-specific; it is not a universal registration requirement for every workspace.

### Part 3 changes started

- Aligned quotation confirmation's authorization and database writes with the live quotation RLS policy; the function now uses the authenticated workspace client for quotation reads/writes rather than relying on service-role bypass.
- Extended quotation Edge Function tests for server-confirmed persistence, authoritative totals, duplicate retry idempotency, changed-payload conflicts, mismatched document-line rejection and role denial.
- Added a migration replay/schema test for quotation confirmation columns, workspace-scoped idempotency and existing RLS role boundaries.
- Added the Main Workspace invoice payment ledger against canonical `public.invoices`; legacy `global.*` payment ledgers remain separate.
- Added an atomic, workspace-scoped, idempotent payment RPC with overpayment prevention, currency/date validation, payment history, and paid-balance updates.
- Added a server-only trigger guard for issued-invoice `amount_paid_minor` and `status`, preventing authenticated clients from directly forging payment balances/status.
- Kept payment recording restricted to admin/manager; accountant remains read-only. Payment-history SELECT is workspace-scoped for admin/manager/accountant.
- Reused existing SalesTab and PaymentLogs integration; they already call the payment Edge Function, read the canonical payment ledger and display partial/full balances. No duplicate payment UI was added.
- Extended CI migration replay to apply the quotation and payment migrations twice and run both schema/RLS integration tests.
- Fixed a Playwright strict-locator ambiguity: the partially-paid label can appear in multiple invoice summary/list locations, so the browser test now asserts the first visible match.

### Remaining Part 3 acceptance work

- Complete frontend → Edge Function → SQL/RPC integration review for both invoice and quotation flows.
- Verify invoice exactly-once issuance, quotation confirmation idempotency, failure recovery, and no implicit quotation-to-invoice conversion.
- Verify mobile/desktop interaction and final PDF/preview/download/share totals for both document types.
- Reconcile migration order and idempotency, RLS and role permissions, deployed function versions/source parity, and production migration ledger.
- Run the applicable lint, typecheck, build, unit, integration, security, migration-validation, CI and browser workflows; record exact run links and outcomes. Do not mark unavailable live/provider checks as passed.
- Produce the final country/provider capability matrix, migration/function release manifest, verified test evidence, blockers and release steps.

## Part 3 release manifest

**Source branch:** `feat/part3-tax-integration-release-readiness`  
**Canonical PR:** [#456](https://github.com/pycgamingstudio-sys/Plivex.in/pull/456), Draft, stacked on Part 2 branch `feat/part2-tax-summary-confirmation`.

**Database migrations**
- `20261216000100_main_workspace_quotation_tax_confirmation.sql`
- `20261216000200_main_workspace_invoice_payment_ledger.sql`

**Edge Functions**
- `workspace-quotation-tax` — adds explicit `confirm` action; calculate remains preview-only.
- `record-invoice-payment` — new authenticated, service-RPC-backed payment endpoint.
- `save-invoice` — Part 2 tax-summary issuance integration.
- `set-invoice-reminder`, `confirm-payment-reminder`, `sweep-invoice-reminders` — remaining-balance awareness.

**Frontend / document surfaces**
- `GlobalTaxEditor.jsx`, `Home.jsx`, `QuotationModal.jsx`, `SalesTab.jsx`, `InvoiceHistory.jsx`, `PaymentLogs.jsx`, `quotationPdf.js`, and the existing invoice PDF/share path.

**Release gates**
- Apply migrations in order only after Part 1 and Part 2 are merged and the production backup/rollback plan is confirmed.
- Deploy the exact reviewed Edge Function source versions, including the new payment function, only after all current-head checks pass.
- Verify production migration ledger, schema, RLS, Edge Function source/version parity, and the seven-country smoke matrix after deployment.
- Keep US ZIP-level and Canada baseline-only disclosures visible in final documents.
- No production deployment, merge, data mutation or secrets change has been performed in Part 3.

## Release boundary

- Part 3 is source/test/release-readiness work only.
- PRs #450 and #455 remain Draft/unmerged; Part 3 will also remain a Draft PR until its checks and review are complete.
- No merge, production migration, Edge Function deployment, production data change or provider-secret change is authorized by this task.
- UAE HR & Payroll Project B, its five-part plan and PR #446 remain separate and untouched.
- Provider capability limits remain explicit: US TaxAutomator ZIP estimates and Canada baseline estimates are not represented as independently verified full-jurisdiction tax determinations.
