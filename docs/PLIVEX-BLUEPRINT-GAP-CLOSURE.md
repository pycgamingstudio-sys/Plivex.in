# Plivex Blueprint Gap Closure Register

**Review date:** 29 November 2026  
**Source of scope:** `Plivex_vs_Refrens_Complete_Strategy_Blueprint.pdf`  
**Target:** PR #260 — consolidated Stages 1–3  
**Release boundary:** This register is a code-and-test audit. A schema, UI panel, passing unit test, or provider setup screen does not by itself prove a production-ready workflow.

## Part 1 implementation additions — 30 November 2026

The following forward-only changes are now in the consolidated branch. They are not production-applied; their status remains pending until the full combined migration replay, tests and acceptance checks pass.

- **Procurement matching:** explicit supplier-bill-to-PO links, workspace tolerance policy, receipt-ledger accepted-quantity matching, weighted PO unit-cost comparison, reasoned owner/admin overrides, and duplicate posted supplier-invoice protection. Legacy unlinked bills retain their existing posting path.
- **Supplier identity:** purchase orders can be bound to the canonical supplier record at bill-link time; a bound supplier identity cannot be silently changed.
- **Customer self-service:** a customer account must have a verified email matching the customer record and an explicit owner/admin workspace grant. The portal lists only that customer's issued invoices and shared quotations, supports accept/decline responses, records response events, and supports revocation.
- **Main Workspace domain context:** legal entities are separate from workspaces; financial source records carry legal entity, statutory country, tax jurisdiction and functional currency while retaining transaction currency. Existing workspaces receive a default entity derived from their saved business profile. Branches are linked to entities and cross-entity branch assignments are rejected.
- **Migration discipline:** all Part 1 forward migrations are added to the disposable replay manifest; no production migration, provider activation or PR merge has been performed.

Automated verification must still prove replay from the reviewed baseline, existing seven-country regressions, role and RLS boundaries, customer-portal isolation, procurement match failure/override paths, and full frontend lint/typecheck/build. Passing source-contract tests alone is not production acceptance.

## Guardrails retained

- Keep the Supabase backend and the single **Main Workspace** architecture.
- Preserve the seven currently supported countries: India, USA, UK, UAE, Canada, Australia and Singapore.
- Do not alter existing plan prices, Paddle product/price identifiers, customer entitlements, workspace identity or checkout currency without a separately reviewed migration.
- No production migrations, provider activation, tax filing, payment execution or merge is performed by this PR.
- External provider capabilities remain labelled as setup-required or inactive until credentials, provider approval and real sandbox/live smoke tests exist.

## Current implementation evidence

| Blueprint area | Present in the consolidated code | Remaining work |
|---|---|---|
| Sales documents | Invoices, quotations, sales orders, delivery challans, credit/debit note drafts, recurring invoice drafts and share links | Complete remaining document-to-ledger edge cases; authenticated verified-customer portal now implemented in branch, pending combined verification |
| India GST | Existing GST arithmetic, same-state CGST/SGST and inter-state IGST, HSN/SAC/UQC persistence, GSTR-1 draft/export, GSTR-2B CSV import/matching, GSTR-3B worksheet/calendar; unverified GST rules remain draft-only and cannot issue tax invoices | QRMP/IFF, GSTR-9/9C, Form 26AS import/reconciliation, complete statutory ITC utilisation, live GSTIN verification, filing and legal review/promotion of draft rules |
| E-invoice / e-way bill | Internal preparation records, payload validation, idempotency and provider-secret references | Authorized IRP/GSTN adapter, sandbox verification, IRN/acknowledgement lifecycle, cancellation and e-way lifecycle; no government submission is enabled |
| TDS | Workspace-scoped TDS records, validations and audit | Verified section/rate/threshold registry, threshold alerts, challan/26AS reconciliation and filing adapter |
| Accounting | Double-entry journal foundation, chart of accounts, trial balance, general ledger, P&L/balance sheet, period close, cash-flow reporting | Verify all source events post exactly once; close adjustments, vendor statement reconciliation and complete receivable/payable ageing |
| Banking / FX | CSV statement import with idempotent retries and review-first suggestions for invoices, expenses, customer refunds and supplier bills; partial/split customer and supplier payment allocations; opening/closing reconciliation with unresolved-row guard, period locks, audited manager/admin reconciliation-only adjustments; manual dated FX rates; currency-scoped reports; AR/AP ageing with due-date buckets, issued credit/debit notes, refunds, supplier credits and payment-ledger difference checks | Direct bank/Open Banking feeds, provider consent lifecycle, vendor statement import/matching and realized/unrealized FX close controls; reconciliation-only adjustments do not post journals |
| CRM | Customer/lead records, configurable pipelines, ownership, activity/audit, follow-up reminders and conversion | Website lead-capture forms, customer communication history and tested external lead-source adapters |
| Inventory / procurement | Stock movements, warehouses, serial/batch traceability, transfers, purchase orders, GRN/receipts, returns, supplier onboarding, batch cost layers, invoice-level immutable stock-cost snapshots, deferred idempotent COGS journals, PO-to-bill three-way matching with receipt-ledger quantity checks, canonical supplier binding and duplicate supplier-invoice guard; new Part 1 changes pending combined replay | COGS reconciliation/retry operations and reversal lifecycle, demand-based replenishment, stock forecasting and supplier self-service order/document lifecycle |
| Team / governance | Role checks, branch scoping, sequential approvals, permission delegation, audit events and controlled exports; active-branch status is checked before owner/admin branch bypass, the trigger uses the signed JWT role claim, and the legacy quotation RPC is restricted to the service role behind the authenticated Edge Function boundary | Table-by-table RLS and SECURITY DEFINER review; expiry/revocation edge cases and branch-level report regression; new legal-entity/functional-currency context pending combined replay |
| Documents | Private OCR worker and review-first extraction; electronic-signature audit record | Secure searchable document vault lifecycle and qualified DSC/eSign integration; current signature record is not a certified signature |
| API / webhooks / MCP | Scoped public API with stable cursor pagination, bounded request bodies, structured errors, idempotent `leads.create` write scope, rate limits, webhook security and cursor-paginated MCP JSON-RPC read tools | Additional reviewed resource write scopes, developer onboarding/docs, key rotation and provider-specific integration tests |
| Automation | Scheduled reminders/follow-ups, execution history, retries/dead-letter replay, and a visual event/schedule builder with validated invoice-status, lead-stage and signed-webhook conditions; current action catalog remains limited to review-task creation | Approval-gated actions and an expanded, explicitly safe action catalog; no autonomous financial writes or external messages |
| Commercial engine | Country/currency price registry, Paddle checkout/webhook contracts and entitlement foundations | Verify each live provider price object, grandfathering and plan-to-feature mapping without changing existing identifiers |
| Global operations | Seven-country identity/localization foundations, Main Workspace country/currency guards and FX-aware reports | Country-by-country tax/legal verification, consolidated branch/country reporting and localization smoke tests |

## Differentiators added in this continuation

The analytics engine now includes deterministic, review-only helpers for:

- A transparent, currency-scoped business health score with component explanations.
- Invoice data-quality findings (duplicate invoice numbers, missing customer/date and invalid due-date ordering).
- Possible duplicate expenses using exact vendor/date/amount/currency fingerprints.
- Stock reorder suggestions using configured low-stock thresholds, with optional lead-time and safety-stock inputs.

These are operational heuristics, not autonomous AI decisions, audited financial statements or guarantees. They do not alter records or place purchase orders automatically.

## Explicitly not production-enabled without external prerequisites

1. **GSTN / IRP:** authorized provider agreement, credentials, sandbox evidence and legal review are required for IRN, e-way bill and return filing.
2. **Direct bank feeds:** bank/Open Banking provider access, consent handling, security review and live account tests are required.
3. **Shopify, Meta Lead Ads, IndiaMART and TradeIndia:** merchant/app credentials, webhook subscriptions, provider review and mapping tests are required. A catalog entry or generic webhook endpoint is not a live integration.
4. **WhatsApp and OCR:** owner-managed Meta/Gemini secrets and real delivery/document smoke tests are required.
5. **Qualified signatures:** a signature audit trail is not DSC, Aadhaar eSign or qualified eIDAS signing.
6. **Supabase Auth security settings:** leaked-password protection must be enabled and tested in the project Auth configuration; a repository migration cannot honestly certify that dashboard setting.
7. **Security findings:** the current Supabase scan reports 15 RLS-without-policy INFO findings and 71 authenticated-executable SECURITY DEFINER WARN findings; inspect each object rather than treating aggregate counts as vulnerabilities. Do not mark them resolved from aggregate counts or broad grants.

## Priority for the next implementation pass

### P0 — correctness and protection
- Re-run migration replay and the full disposable PostgreSQL business-flow suites.
- Verify invoice-to-journal, payments/refunds, tax snapshots, period close and Main Workspace country/currency boundaries.
- Review every flagged RLS policy and SECURITY DEFINER function; test cross-workspace denial and least-privilege execution.
- Verify plan/entitlement checks at server-side write boundaries.

### P1 — business workflow completeness
- Vendor statement reconciliation and complete AR/AP ageing.
- Inventory valuation and reviewed replenishment workflow.
- Customer portal and supplier self-service completion.
- TDS threshold alerts and 26AS reconciliation.
- QRMP/IFF and annual-return preparation worksheets, explicitly labelled as preparation only.

### P2 — external ecosystem and differentiation
- Provider-backed Shopify and marketplace lead connectors.
- Direct bank feed adapters.
- Visual automation builder with approval/idempotency/audit controls.
- Product/customer profitability and trend forecasts. AI/Nova and voice assistant scope is explicitly excluded from this non-AI blueprint pass.
- Industry onboarding templates and consolidated branch/country dashboards.

## Definition of done

A workstream is not complete until its database and server-side behavior, Main Workspace/country scope, role enforcement, error recovery, idempotency, audit trail, regression tests and realistic end-to-end path are verified. External integrations additionally require provider sandbox/live evidence. No tracker item should be marked complete based only on file presence or a passing source-contract test.


## Fresh Supabase verification — 29 November 2026

- Security advisor re-run at `2026-11-29T07:29:28Z`: 16 `rls_enabled_no_policy` findings (INFO), 72 `authenticated_security_definer_function_executable` findings (WARN), and 1 `auth_leaked_password_protection` finding (WARN).
- All 16 RLS-without-policy tables were checked against live table ACLs. None grants table privileges to `authenticated` or `anon`; the listed grants are restricted to `service_role` (and platform ownership). This reduces direct PostgREST exposure for these tables, but does not replace review of service-role call paths, views, functions or future grants.

- Tax registry read-only snapshot on 2026-11-29: 88 baseline rules exist across the seven supported countries (IN 8, US 53, CA 18, GB 3, AE 2, AU 2, SG 2). All 88 are currently draft; zero are verified. Source URLs and review dates are populated, but a draft status is not legal verification and no rows were promoted.
- Draft-rule handling is fail-closed for issuance: non-India taxable invoices require a verified rule; India invoice drafts remain saveable for review, but an India tax invoice cannot issue while any selected GST rule is draft_test or needs_review. ALLOW_DRAFT_TAX_RULES remains opt-in for test environments only. Quotation tax calculations using draft rules retain a draft_test warning.

- The 72 SECURITY DEFINER findings include Nova/assistant functions and non-AI workspace functions. A finding means authenticated execution is granted; it is not by itself proof of an exploit. The non-AI functions still require argument-tampering, cross-workspace denial, role and least-privilege tests. Do not mass-revoke execution because application RPC flows may depend on these functions.
- Leaked-password protection remains a project Auth configuration warning. It cannot be certified or fixed by a repository-only change; enable it in Supabase Auth settings and verify with an authentication test.
- Combined PR #260 code commit `60a30df2a491f1770073ad5d82c1e3d54479f4d2` passed the CI build, isolated Global Foundation tests, disposable PostgreSQL migration replay/integration (including invoice COGS posting and quotation RPC privilege checks), and migration-branch validation. A documentation-only refresh follows this tested code commit and triggers a final CI rerun.
- No production migration, provider activation, deployment or PR merge was performed as part of this audit.


## Follow-up implementation — 29 November 2026

- Hardened branch access so owner/admin membership bypass is evaluated only after the requested branch is confirmed active. Added regression coverage and a disposable PostgreSQL replay assertion.
- Updated the branch assignment trigger to use the signed Supabase JWT role claim rather than the deprecated role helper; authenticated execution remains revoked for the trigger function.
- Expanded the deterministic automation builder to configure supported lead-stage and signed-webhook conditions alongside invoice-status conditions. Dry-run preview now applies the same condition allowlist and validation boundaries as rule creation.
- Latest combined branch CI on commit `b93f148789180a8afcac77fc7bc01faa1a3a78ba`: CI passed; Global Foundation CI passed. These checks do not certify external provider connectivity or production deployment.


## Inventory accounting follow-up — 29 November 2026

- The existing invoice stock-cost snapshot migration now also posts a deferred `inventory_cogs` journal after invoice issuance has finished allocating stock. The source-type CHECK is replaced by discovering all existing `source_type` checks, avoiding PostgreSQL's generated constraint-name mismatch.
- Posting requires every allocation to have a known batch cost, uses the workspace's seeded Inventory (1200) and Cost of Goods Sold (5000) accounts, matches the workspace currency, and is idempotent per workspace/invoice.
- Untracked allocations remain visible in `global.invoice_stock_valuation` and deliberately prevent partial/understated COGS posting. If allocation valuation is later corrected, the deferred update trigger can retry the posting.
- Added source-contract and disposable PostgreSQL integration coverage for the batch-cost snapshot, balanced COGS journal, and idempotent invoice retry. Migration replay and CI passed on the tested code commit noted above; no production migration or deployment was performed.


## Banking and party ageing follow-up — 29 November 2026
- Added manager/admin-only signed reconciliation adjustments with a required reason, idempotency key, period-lock check and audit event. Approved adjustments participate in the statement balance calculation; the UI labels them reconciliation-only because they do not create a journal entry.

- Added a Main Workspace AR/AP ageing RPC with current, 1–30, 31–60, 61–90, 91+ and undated buckets, grouped by party and currency.
- Receivables account for issued credit/debit notes and refunds; payables show supplier credits separately and net payable after credits. Both sides expose cached-versus-ledger payment differences; receivables also expose refund-ledger differences.
- Added responsive receivables/payables ageing tables to the banking/accounting screen and disposable PostgreSQL integration coverage for bucket reconciliation and cross-workspace denial.
- Extended bank match suggestions to include exact customer-refund and supplier-bill candidates, with workspace-scoped links and a one-target confirmation guard. Confirmation links the statement row only; payment allocation and journal posting remain separate actions. Added an audited Reject suggestion action that clears the proposed link and returns the row to the unmatched queue; rejection, re-suggestion and confirmation retries are idempotent. Disposable PostgreSQL coverage exercises refund and supplier-bill match, reject, re-suggest and duplicate-confirm paths.

## Public API follow-up — 29 November 2026

- Added stable keyset pagination ordered by `created_at` and `id` to public API and MCP read tools, with validated opaque cursors and bounded page sizes.
- Added an idempotent `leads.create` endpoint using the `leads.write` scope, normalized inputs, request hashing, correlation IDs and the existing server-side idempotency RPC.
- Enforced a 6 MiB request-body ceiling and structured malformed/oversized request errors. These write capabilities remain limited to lead creation; no financial writes are exposed.

## Scope clarification — non-AI blueprint

- Plivex Nova, voice assistant features and AI-provider integrations are excluded from this non-AI blueprint completion target. Existing assistant code is not removed by this register.
- The blueprint is not 100% complete while any code-level gap above remains open or any external provider dependency lacks sandbox/live evidence.
- Current PR head verification must be reported separately from historical CI runs; a prior green run must never be presented as current-head evidence.
