# Seven-Country Tax Foundation — Progress

**Issue:** [#449](https://github.com/pycgamingstudio-sys/Plivex.in/issues/449)  
**Execution branch:** `feat/part1-seven-country-tax-foundation`  
**Baseline:** `main` at `5d92385e12f17c0ab8bace9f174c91158d834ad3` (2026-12-15)  
**Current status:** Part 1 in progress. Part 1 is not complete. Parts 2 and 3 have not been started.

## Scope boundary

This work is only invoice + quotation tax for IN, US, GB, AE, CA, AU and SG. UAE HR & Payroll and its original five-part plan remain separate; PR #446 and its branch are untouched.

## Part 1 — Tax foundation and seven-country rule/API coverage

### Verified architecture from the baseline

- Internal tax engine routing: India (IN), UAE (AE), Singapore (SG).
- External tax-rate routing: USA (US), UK (GB), Canada (CA), Australia (AU).
- External provider mapping: US → TaxAutomator; GB/AU → Avatcado; CA → Canada Sales Tax API.
- Payroll calculation remains a separate `rel_tax` action and was not changed.
- The API cache migration sets a 30-day expiry and uses workspace/provider/input-specific cache identity.

### Findings requiring completion before Part 1 can be marked complete

1. US TaxAutomator integration is ZIP-level rate estimation, not a full-address local-tax determination. The provider's own example says a ZIP rate is an estimate and does not determine nexus, product taxability, exemptions or remittance. It must not be represented as a verified full-jurisdiction tax result.
2. Canada Sales Tax API describes its historical rate dataset as community-maintained and asks users to report discrepancies or missing future rates. Its returned rates are baseline reference data, not independent legal verification.
3. Avatcado's rates endpoint reports official current country rates and timestamps, but its own documentation leaves product/category applicability to the integrating application. The current integration must not infer product tax treatment from a standard rate.
4. The provider API contracts do not establish full historical effective-date coverage for every country/rule. Historical dates must not silently receive a current rate.
5. Seven-country tax treatment coverage, US state/local and Canadian province/territory rules, source/effective-date windows, registration requirements, discount/shipping taxability and currency rounding still require systematic verification.

Provider documentation reviewed:
- TaxAutomator ZIP-level API example: https://taxautomator.net/sales-tax-api-example
- Avatcado rate API coverage and limitations: https://www.avatcado.com/pricing
- Avatcado service scope: https://www.avatcado.com/about
- Canada Sales Tax API dataset limitations and historical endpoint: https://salestaxapi.ca/

### Changes committed on this branch

- `3da59593332d03327f3323aef22401e9898deb8a`: expired cache fallback no longer accepted as usable tax data.
- `52697b5e05af72ffc6765726f48848291e1849b0`: regression tests updated for expired-cache rejection.
- `453de77a6eb4e5697282b729956cbc89372968d2`: tests assert fail-closed behavior when cache is expired.
- `fdd5636eded16a277c3dc24b5b98ee0c36cbf9af`: provider failures, invalid responses, stale provider-cache responses and out-of-period rates now fail closed instead of silently returning `null` for a DB fallback.
- `9519c39ee5e6260c8f1572fffe6a4377e13072bd`: API-router regression tests updated for fail-closed behavior.
- `3475903c496b7c33ff2f35cb1a99c902dc03b2e6`: US ZIP-level provider rates explicitly classified as estimates.
- `d151ad59ae12ff5ad5e677d9fa5434865654015d`: regression test asserts US ZIP estimate classification.
- `986edf779e69b9454ee098b83b962fcb11dc7f4f`: US ZIP estimates are no longer marked as independently verified by the invoice tax resolver.

### Verification still required

- Run the tax API cache/router tests and all affected invoice/quotation tax tests in CI.
- Inspect all seven country rule records and publication state in the actual schema; verify all date windows and jurisdiction coverage.
- Verify exact deployed Edge Function source/version and required secrets/provider configuration without exposing secret values.
- Verify cache TTL and cache matching behavior against the migration and live schema (read-only).
- Confirm no production migrations, function deployments, merges or live data changes occurred. None were performed as part of this branch work.

## Part 2 — Unified invoice + quotation confirmation and issuance

Not started. Keep the approved behavior: invoice Tax Summary Confirm atomically/idempotently issues the final tax invoice; quotation confirmation only persists its tax snapshot and never creates an invoice.

## Part 3 — Full integration, branded UX, verification and release readiness

Not started. Includes end-to-end document flows, desktop/mobile UX, RLS/security, migration and deployed-source parity, full tests and release readiness.

## Release boundary

This branch contains proposed source changes only. No merge, production migration, Edge Function deployment or production release has been performed. Do not mark any part complete until its acceptance checks have evidence.
