# Part 2 — Tax API integration and DB cache vault

Status: implementation branch; not deployed. The Edge Function is authenticated and resolves the caller's Main Workspace from the signed-in user. It never trusts a client-supplied workspace ID.

## Request contract

POST `/functions/v1/tax-api-integration` with a Supabase user JWT:

```json
{
  "action": "tax_rate",
  "input": {
    "countryCode": "US",
    "region": "CA",
    "postalCode": "90210",
    "effectiveDate": "2026-12-15"
  }
}
```

For income/take-home calculations:

```json
{
  "action": "payroll_calculation",
  "input": {
    "countryCode": "GB",
    "income": 60000,
    "incomePeriod": "yearly"
  }
}
```

Supported country codes are IN, US, GB, AE, CA, AU and SG. `tax_rate` routes US/CA to TaxAutomator and GB/AU to Avatcado. The other tax-rate countries return a structured unsupported-provider error rather than a fabricated rate. `payroll_calculation` routes to rel.tax.

## Provider contracts

- **TaxAutomator:** `GET https://taxautomator.net/api/v1/rates?zip={postalCode}&date={effectiveDate}`; bearer API key. The current public provider examples document the endpoint and bearer/header authentication. The `X-Project-ID` header is marked TODO in the adapter and must be confirmed against the account's current OpenAPI contract before live use. Source: https://taxautomator.net/sales-tax-api
- **Avatcado:** `GET https://api.avatcado.com/v1/rates/{countryCode}`; bearer API key; normalize the `{ data, meta }` envelope. The adapter uses the documented country-specific path and the official response envelope. Rates are current country-level lookups, not item taxability determinations. Sources: https://www.avatcado.com/pricing and https://www.avatcado.com/vat-rates
- **rel.tax:** `POST https://rel.tax/v1/calculate/{lowercaseCountryCode}` with income and country-specific allowlisted options; no API key. The adapter maps the documented UK `region` and Canada `province` fields and supports documented options for US, India, UAE, Australia and Singapore. The current public OpenAPI schema does not define a historical `taxYear` request field, so the adapter rejects it rather than silently returning a current-year calculation as a historical result. Sources: https://rel.tax/ and https://rel.tax/openapi.json

All provider adapters use an 8-second timeout and bounded retries for transient failures/429s. Credentials are read only inside the Edge Function using `Deno.env.get`. No secrets are committed or exposed to the browser.

## Cache and quota behavior

- Cache identity is SHA-256 over canonical, normalized input plus workspace and provider. Country, region, postal code, tax year (when the provider supports it), exact income/amount and calculation options participate. rel.tax currently documents no historical tax-year input; requests that include one are rejected by its adapter.
- A fresh row returns `HIT_FRESH`, increments hit count atomically and makes no provider call.
- A miss/expired row claims a short refresh lease, atomically reserves monthly outbound quota, fetches and normalizes the provider response, then stores a 30-day expiry.
- The store RPC preserves the immediately previous payload/hash and marks `value_changed`; equal canonical response hashes increment `unchanged_refresh_count` and update `last_unchanged_at`.
- If a provider fails, is rate-limited, or the local monthly cap is reached, an existing response is returned as `FALLBACK_STALE` with `degraded: true`. Without an existing payload, the handler returns a structured error.
- Cache, quota and incident tables are service-role-only. Cache entries are workspace-isolated. Incident rows contain only a bounded error code and HTTP status, not raw request/response data.

Default monthly outbound caps are 5,000 requests per workspace for TaxAutomator and Avatcado and 2,000 for rel.tax. Override server-side with `TAX_API_MONTHLY_LIMIT_TAXAUTOMATOR`, `TAX_API_MONTHLY_LIMIT_AVATCADO`, or `TAX_API_MONTHLY_LIMIT_REL_TAX`. These are Plivex safety caps, not statements of provider plan limits.

## Required Supabase secrets

Set these through the Supabase Edge Function secret manager (never in frontend env or source control):

- `TAXAUTOMATOR_API_KEY`
- `TAXAUTOMATOR_PROJECT_ID`
- `AVATCADO_API_KEY`

The migration and Edge Function are not applied/deployed by this branch.

## Verification

Run `npm run test:tax-api-integration`. The tests cover:

1. Cache miss: provider called once, quota reserved once, normalized response stored.
2. Fresh cache hit: hit count increments; provider and quota are not called.
3. Expired cache with unchanged response: `value_changed=false`, unchanged counter increments, previous payload is retained.
4. Expired cache with changed response: old payload/hash are preserved and `value_changed=true`.
5. Provider failure and quota exhaustion: stale response is returned with `FALLBACK_STALE` and an incident recorded.
6. No prior cache: upstream failure becomes a structured error.

For disposable-database verification, apply the migration to a fresh local Supabase/PostgreSQL instance, then call the Edge Function with a test user JWT. Seed a row with `expires_at = now() - interval '31 days'` to simulate expiry; do not edit production cache rows. Use provider test credentials where available, or inject a fake provider in the unit tests. Never test by changing production expiry timestamps or by intentionally exhausting a live provider quota.

## Provider integration boundary

The TaxAutomator project-ID header remains an account-specific integration TODO pending confirmation; public documentation confirms API-key/Bearer authentication but does not document that header. The adapter does not claim the provider request has been live-verified. Avatcado's official country-specific route and Bearer auth are implemented, but the request has not been live-tested with the account's key. Avatcado rates describe published country rates; Plivex must continue using its own jurisdiction, registration, effective-date and product-taxability rules before calculating invoice tax. rel.tax is an income/take-home calculator and is not a substitute for indirect-tax rules.

## Invoice and quotation tax integration boundary

The tax API cache is intentionally not a source of automatic invoice or quotation tax amounts:

- **Quotation path:** `QuotationModal` invokes `workspace-quotation-tax`; that server endpoint resolves the effective, workspace-country rule through `resolveSupabaseTaxRule` and calculates integer-minor-unit tax snapshots.
- **Invoice path:** `save-invoice` resolves the same database tax catalogue and stores the selected rule/version/source in the invoice snapshot. India keeps its explicit GST-slab and intra/inter-state ledger path.
- **US:** state baselines are incomplete for local rates, product taxability, sourcing and nexus; both server tax paths fail closed to manual review. A ZIP-level provider lookup is not enough to calculate an invoice tax amount.
- **Canada:** province-level GST/HST/PST/QST components are resolved from the published catalogue. Provider rates are not allowed to overwrite the catalogue or bypass product-specific exceptions.
- **GB/AU:** Avatcado is reference-rate data only; its provider contract is not live-verified and it does not decide a product's VAT/GST treatment. AE/IN/SG continue to use the database-backed tax path.

Therefore Part 2 currently supplies a separate authenticated, cached external-rate/payroll API capability; it is **not yet called by the quotation or invoice tax calculators**. This is deliberate fail-closed behavior, not a missing automatic tax fallback. Before any future UI/reference lookup is connected, confirm the provider contracts and credentials, display external values as reference-only, and keep tax calculation bound to the reviewed tax rule, transaction date, jurisdiction, registration and product classification. Never auto-apply a provider response as an invoice tax rate.
