# Seven-Country Tax Foundation — Part 1 Progress

**Issue:** [#449](https://github.com/pycgamingstudio-sys/Plivex.in/issues/449)  
**Draft PR:** [#450](https://github.com/pycgamingstudio-sys/Plivex.in/pull/450)  
**Branch:** `feat/part1-seven-country-tax-foundation`  
**Latest reviewed branch commit:** `5b33e1ab611ecf3404d4baea5c3f028dba3e1fb7`  
**Status:** Part 1 remains in progress. Parts 2 and 3 have not been started.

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

## Remaining blockers before Part 1 can be complete

1. **USA:** full-address state, county, city and special-district calculation is not available from the current ZIP-level provider. Final tax issuance must remain blocked for unresolved local jurisdiction or nexus.
2. **Canada:** province/territory rates exist as baseline estimates only. Product/category applicability, province-specific components, effective windows and authoritative source verification remain incomplete.
3. **India:** the current Main Workspace path still relies on the legacy manually selected GST-rate adapter. A source-backed, effective-dated HSN/SAC rule pack is not loaded and verified end-to-end.
4. **All countries:** production database rule rows are currently flagged baseline-only. The new source-controlled special-treatment rules are branch code, not yet published production rule versions.
5. **Compliance evidence:** country-specific registration, collection-obligation, place-of-supply, discount, shipping, rounding and historical-date coverage still need end-to-end acceptance evidence across all seven countries.
6. **Release parity:** this branch has not been merged. No production migration or Edge Function deployment has been performed, so the proposed source changes are not live.

These are real coverage/data/provider gaps, not UI tasks that can safely be hidden by a default rate. They must remain fail-closed until authoritative data and an approved provider capability are available.

## Verification and release boundary

- Earlier reviewed head `28d2150ec8f9db52196803e351c9f65507bcf16d` passed CI, Global Foundation CI, migration validation, CodeQL and isolated PR preview. The newer US quotation estimate and confirmation changes at `5b33e1ab611ecf3404d4baea5c3f028dba3e1fb7` require their own completed checks.
- No production migration, Edge Function deployment, merge or production data change has been performed.
- No provider secrets or secret values were changed.
- PR #450 remains Draft.
- Part 2 and Part 3 remain untouched.

Part 1 must not be marked complete until the remaining blockers above have verified evidence and the required checks pass.
