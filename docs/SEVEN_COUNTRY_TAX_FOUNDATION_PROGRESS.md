# Seven-Country Tax Foundation — Part 1 Progress

**Issue:** [#449](https://github.com/pycgamingstudio-sys/Plivex.in/issues/449)  
**Draft PR:** [#450](https://github.com/pycgamingstudio-sys/Plivex.in/pull/450)  
**Branch:** `feat/part1-seven-country-tax-foundation`  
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

## Verification and release boundary

- Earlier reviewed head `28d2150ec8f9db52196803e351c9f65507bcf16d` passed CI, Global Foundation CI, migration validation, CodeQL and isolated PR preview. The newer US quotation estimate and confirmation changes at `5b33e1ab611ecf3404d4baea5c3f028dba3e1fb7` require their own completed checks.
- No production migration, Edge Function deployment, merge or production data change has been performed.
- No provider secrets or secret values were changed.
- PR #450 remains Draft.
- Part 2 and Part 3 remain untouched.

Part 1 is complete at commit `6c4f944b44db8f3f722e73263b74db0fb94616e7`; CI, Global Foundation CI, migration validation, CodeQL and isolated Cloudflare preview all passed. PR #450 remains Draft/unmerged and no production migration or Edge Function deployment was performed. Part 2 implementation is in PR #451 and is not complete until its latest-head CI, Global Foundation CI, migration validation, CodeQL and isolated preview all pass. Part 3 remains not started.
