# Part 1 + Part 2 — Merge handoff and continuation record

**Repository:** `pycgamingstudio-sys/Plivex.in`  
**Workspace model:** one Main Workspace across IN, US, GB, AE, CA, AU and SG.  
**Release boundary:** no production migration, Edge Function deployment, or merge has been performed.

## Pull request dependency order

1. **Part 1 — PR #438:** [Zero-API Foundation & Accounting Safety](https://github.com/pycgamingstudio-sys/Plivex.in/pull/438)  
   Branch: `feat/part1-zero-api-accounting-safety`  
   Base: `main`  
   Last audited head: `8688d67e706cda968a8eaabfc287af95f4f9d339`  
   State at handoff: open, Draft, not merged.
2. **Part 2 — PR #439:** [API integration engine with DB-vault 30-day caching](https://github.com/pycgamingstudio-sys/Plivex.in/pull/439)  
   Branch: `feat/part2-api-integration-db-vault`  
   Base: `feat/part1-zero-api-accounting-safety` (intentionally depends on Part 1)  
   Last audited code head: `daad8ff1e29babd1cad0d17af7ea01efb0083234` (this handoff refresh is documentation-only)  
   State at handoff: open, Draft, not merged.

**Required merge order:** merge PR #438 first after approval. Then retarget PR #439 to `main`, verify that its diff contains only Part 2 changes, rerun all required checks, and merge it only after a separate explicit approval keyword. Do not enable auto-merge.

## Part 1 — implemented scope

- BigInt-backed half-up rounding, per-line tax rounding and signed invoice round-off.
- Main Workspace and Global journal round-off posting to dedicated account 4190; existing invoice values default to zero.
- Local GSTIN PAN-entity/base-36 checksum and ABN Modulus-89 validation; offline identifier format checks for seven countries.
- Global accounting period close/reopen controls, role checks, immutable audit events and reversal workflow.
- Deterministic India GST evaluator validates supplied source-backed rule sets and fails closed on ambiguous/missing rules.
- Read-only production inventory of 88 verified tax-rule records: US 53, CA 18, IN 8, GB 3, AE 2, AU 2, SG 2. All are `baselineOnly: true`; they are not a product/HSN/SAC taxability catalogue.
- Shared server resolver changes are used by both `workspace-quotation-tax` and `save-invoice`. The quotation path resolves and snapshots a published rule; invoice draft/issue flow resolves and snapshots the applicable rule. India keeps explicit GST slab and intra/inter-state handling. Canada uses province components. GB/AE/AU/SG use effective-dated rules. US stays manual-review because state baselines omit local tax, product taxability, sourcing and nexus.
- Nova Scotia pre-2025-04-01 historical rate gap fails closed. Canada component source attribution was improved. No new legal rates or product classifications were fabricated.

## Part 2 — implemented scope

- Service-role-only, workspace-isolated `api_cache_vault`, `api_usage_monthly` and minimal `api_cache_incidents`.
- Atomic cache-hit counter, monthly quota reservation, refresh lease/claim/release and cache-store RPCs.
- Authenticated `tax-api-integration` Edge Function; caller workspace is resolved from the authenticated profile and active membership, never trusted from the request body.
- Provider adapters: TaxAutomator (US/CA rate lookup), Avatcado (GB/AU rate lookup), rel.tax (income/payroll calculation).
- Canonical SHA-256 cache identity, 30-day TTL, previous-payload/hash retention, same-value refresh detection, bounded retries/timeouts, quota guard and stale fallback.
- Avatcado `{data: [...]}` array payload normalization fixed; the test now verifies array preservation and metadata timestamp handling.
- Migration: `20261215000400_part2_api_integration_cache_vault.sql`; disposable SQL integration test: `supabase/tests/api-cache-vault.integration.sql`.
- Unit tests: `npm run test:tax-api-integration`.

## Tax pipeline map — do not bypass these boundaries

| Flow | Entry point | Tax source / behavior |
|---|---|---|
| Main Workspace quotation | `QuotationModal` → `workspace-quotation-tax` | Effective-dated `global.tax_rule_versions` via `resolveSupabaseTaxRule`; integer-minor-unit calculation and immutable quotation snapshot |
| Main Workspace invoice | `save-invoice` | Same server resolver; invoice tax calculation and rule snapshot; India GST path preserved |
| Global quotation/invoice operations | `global-quotations`, `global-invoices` | Existing workspace/auth and document workflows; Part 1 authorization changes remain covered by regression tests |
| External rate/payroll API | `tax-api-integration` | Separate reference-rate/payroll capability with workspace-scoped cache; not an automatic invoice/quotation tax calculator |

The Part 2 provider endpoint is intentionally **not** called automatically by quotation or invoice tax calculation. A provider rate alone cannot establish product taxability, tax treatment, registration/collection obligation, exact destination jurisdiction or nexus. US ZIP-level results are not a complete local sales-tax calculation; Avatcado country rates do not classify products. Do not wire provider responses into invoice totals without reviewed legal rule data and explicit, reference-only UI semantics. Details are in `docs/PART-2-API-INTEGRATION-VERIFICATION.md`.

## Provider setup and live-verification limitations

- Required server-side secret names: `TAXAUTOMATOR_API_KEY`, `TAXAUTOMATOR_PROJECT_ID`, `AVATCADO_API_KEY`. Secret values must never be committed or exposed to the browser.
- TaxAutomator's project-ID header (`X-Project-ID` in current adapter) remains TODO pending confirmation against the account's current OpenAPI contract.
- Avatcado adapter now follows the official contract: `GET https://api.avatcado.com/v1/rates/{countryCode}`, Bearer API key, `{data, meta}` envelope. The URL builder and response normalization have unit coverage; no live account-key request has been run.
- rel.tax public calculation contract is documented. Its current OpenAPI schema does not support historical `taxYear`; the adapter rejects that input.
- No live provider request has been claimed or verified without the real credentials and confirmed contracts.

## Verification evidence at the audited heads

### Part 2 head `aa5a3106ef4d20f0dd8091b1e745cbf3f993d4a2`

- **PASS** CI run `49466081840` on code head `daad8ff1e29babd1cad0d17af7ea01efb0083234`: unit tests (including Avatcado route and response normalization), architecture guards, global tests, lint, typecheck and build succeeded.
- **PASS** disposable migration job `152274771515`: Controls bootstrap + Part 2 cache-vault migration + expanded `api-cache-vault.integration.sql` RLS/RPC grants tests.
- **PASS** validation run `49466081787`: TypeScript, Deno type-check of every Edge Function entrypoint, lint, membership tests and desktop/mobile browser smoke tests.
- **PASS** CodeQL run `49466081864`: no new alerts in code changed by this PR.
- **PASS** isolated Cloudflare PR preview run `49466081809` and Workers Builds preview check for `feat-part2-api-integration-db-vault`; no production deployment was initiated by this work.
- **PASS** combined Global Foundation run `49465734029` on the immediately preceding Part 2 head `ff9e64d537ae4f2d5731a85befd8e93976074009`: disposable migration replay and international invoice/payment/quotation/accounting business-flow checks passed. The rerun on the final code head `daad8ff1e29babd1cad0d17af7ea01efb0083234` is pending behind an older in-progress run; Part 1's current-head Global Foundation run passed. The final Part 2 code changes since the preceding combined run are limited to the Avatcado provider URL/contract and its tests.

### Part 1 head `63e4e4269c3901d1c0327be3db8bade8a47baa33`

- **PASS** CI run `49456780825`, validation run `49456780919`, Cloudflare preview and CodeQL checks.
- **PASS** current-head CI `49465704532`, validation `49465704456`, CodeQL `49465704531`, isolated Cloudflare preview `49465704444`, and Global Foundation `49465704459`.
- The earlier WhatsApp test failure on the stale branch was resolved by synchronizing the branch with the already-merged upstream main commit `#437`; no new WhatsApp feature code was authored. The current-head Global Foundation migration replay, including the previously failing test batch, now passes.

## Remaining before merge approval

1. The final Part 2 Global Foundation workflow run is queued behind an older in-progress run. Its immediately preceding combined-branch run passed, and the current Part 1 Global Foundation run passed. Confirm the queued final-head run when GitHub releases it.
2. TaxAutomator's public docs confirm Bearer/API-key authentication but do not document the `X-Project-ID` header. Keep `TAXAUTOMATOR_PROJECT_ID` account-specific and unverified until the account's own OpenAPI confirms the header.
3. Configure the three server-side secrets in the approved secret manager before live provider operation; do not paste secret values into source or chat. No live provider request has been claimed.
4. Re-fetch both PRs and confirm exact head SHAs, base dependency and Draft state before asking for the merge keyword.

## Continuation instructions

- Start from the exact PR/branch/head SHAs above; inspect current GitHub heads before editing.
- Do not redo Part 1 or Part 2 features already listed as implemented.
- Preserve the single Main Workspace model and the server-side tax resolver boundary.
- Do not touch WhatsApp as part of this task.
- Do not merge, deploy, alter production Supabase, or change production secrets until the owner supplies the separate merge/release keyword and explicitly approves any production rollout.
