# Sell Next-Level Blueprint

Status: planning blueprint only. This document does not claim that proposed capabilities are implemented, enabled, or deployed.

## Product goal

Evolve Plivex Sell into a dependable sales operating system for freelancers, small businesses, shops, distributors, wholesalers, and larger multi-workspace businesses. Preserve existing working flows and extend them in place. Avoid duplicate inventory, customer, accounting, or tax engines.

## Current verified baseline (2026-12-17)

- Sell Parts 1–10 were implemented in PR #463 and squash-merged into `feat/clients-part2-fixes-part3-sales-clm`.
- Final CI run 50053503911 completed successfully.
- Parent PR #462 remains open and draft; therefore this integration branch is not yet equivalent to main/production.
- The workspace invoice-template migration was tested in disposable PostgreSQL but has not been applied to production.
- Invoice payment-provider collection is not enabled by the Sell work.
- Contract PDF signing currently has an ASCII-only limitation and is not a qualified eIDAS, Aadhaar eSign, DSC, or government-certified signing service.
- No production deployment is claimed.
- Tax Engine source, rules, calculations, migrations, and production tax services remain out of scope.

## Design principles

1. Audit existing modules and database capabilities before adding anything; reuse canonical records and APIs.
2. Workspace isolation, RLS, role permissions, audit trails, idempotency, and server-side validation are mandatory.
3. No fake payment states, delivery states, signatures, customer data, or analytics.
4. Never auto-issue invoices, collect money, dispatch goods, or sign contracts without explicit user-configured authorization and approval.
5. Keep country-specific tax calculation inside the existing Tax Engine. Sell may integrate approved e-invoicing/payment providers but must not create a competing tax engine.
6. Mobile-first, accessible, responsive, multilingual, currency-aware UX; keep simple workflows fast for small businesses.
7. Each part needs automated tests, browser workflows, database/RLS tests where relevant, and a documented rollback path.

## Proposed expansion: Parts 11–20

| Part | Proposed capability | Intended outcome | Critical acceptance checks |
|---|---|---|---|
| 11 | Invoice payment collection and reconciliation | Secure provider-backed payment links, partial payments, webhook verification, refunds/failed-payment states, and reconciliation | Provider sandbox tests; signed webhook verification; idempotent events; no secret exposure; ledger/payment state consistency; explicit provider activation |
| 12 | Customer-facing sales portal | Secure customer portal for quotations, invoices, documents, approvals, payment status, and communication | Workspace/customer isolation; expiring/revocable links; scoped access; consent and audit logs; mobile browser tests |
| 13 | Returns, replacements, and sales credit workflow | Sales returns/RMA, inspection outcomes, replacement orders, and linked credit notes | Stock movements reconcile; no duplicate credits; source invoice limits; permissions and audit trail |
| 14 | Pricing intelligence and price lists | Customer-specific price lists, tier/volume pricing, valid date ranges, discounts, bundles, and margin visibility | Server-side price validation; no silent margin loss; currency precision; approval thresholds; quote/invoice snapshot integrity |
| 15 | Fulfilment and shipment operations | Pick/pack, partial fulfilment, backorders, shipment tracking, proof of delivery, and carrier integrations | Reservation correctness; partial shipment invariants; retry safety; delivery evidence; no stock going negative through races |
| 16 | Sales workflow automation | Configurable approval, follow-up, quote-expiry, overdue, and handoff workflows | Dry-run/preview; approval gates; deduplication; timezone correctness; pause/disable controls; execution audit |
| 17 | E-invoice and document network integrations | Provider/country adapters for legally supported e-invoice submission, status, QR/reference retrieval, and cancellation | Country-by-country legal/provider review; sandbox certification; signed callbacks; immutable payload/evidence; Tax Engine remains unchanged |
| 18 | Sales analytics and forecasting | Conversion funnel, quote win rate, revenue trends, receivables aging, product performance, and forecast confidence | Workspace-scoped aggregation; source traceability; timezone/currency correctness; no fabricated forecasts; explainable assumptions |
| 19 | B2B distributor and bulk-sales tools | Bulk quotation/order import, customer-specific catalogues, negotiated terms, reorder flows, and partner/API access | Import preview and validation; per-row error report; API scopes/rate limits; idempotency; partner isolation |
| 20 | Enterprise readiness and operational assurance | Advanced audit exports, retention controls, accessibility, localization, performance, disaster recovery, and operational dashboards | Security review; load tests; accessibility checks; backup/restore drill; migration rollback; support diagnostics without leaking tenant data |

## Execution sequence and dependencies

- Start with a discovery audit of current payment, accounting, inventory, customer portal, automation, and e-invoice capabilities. Mark each as existing, partial, missing, or blocked before implementation.
- Parts 11–12 establish trusted payment and customer-facing foundations.
- Parts 13–15 build on canonical stock, sales documents, and fulfilment records.
- Part 16 orchestrates existing approved actions; it must not bypass their permission checks.
- Part 17 requires jurisdiction/provider validation and must call existing Tax Engine outputs without changing tax calculations.
- Parts 18–19 depend on trustworthy source data and scoped APIs.
- Part 20 is a release gate across all previous parts, not merely a visual polish pass.

## Definition of done for every part

- Scope and non-goals documented before coding.
- Existing workflows preserved; no duplicate source of truth.
- Database migrations replay cleanly and have rollback/forward-recovery notes.
- RLS and workspace-isolation tests cover both allowed and denied access.
- Server-side validation, permission checks, idempotency, auditability, and error recovery verified.
- Unit, integration, browser, and build checks pass.
- No fake success states; external provider sandbox/live status is clearly distinguished.
- User-facing UX reviewed on mobile and desktop, including empty, loading, error, and permission-denied states.
- PR is ready only after acceptance evidence is attached. Production rollout is a separate, explicitly verified step.

## Release gates and known blockers

1. Review and safely integrate parent PR #462 before treating the Sell work as part of main.
2. Apply and verify the workspace invoice-template migration through the approved production migration process.
3. Decide and configure invoice payment providers separately; do not reuse subscription credentials or claim collection is active until end-to-end tests pass.
4. Decide whether Unicode-capable, legally appropriate e-signature infrastructure is required; do not market the current ASCII-only flow as certified e-sign.
5. Run production smoke tests after deployment and verify tenant isolation, document generation, reminders, and recovery paths.

## Scope guardrails

- Do not change Tax Engine internals as part of Sell expansion.
- Do not duplicate CRM, inventory, accounting, or customer records when an existing canonical module can be extended.
- Do not activate payment, email, carrier, e-invoice, or automation providers without explicit configuration and authorization.
- Prioritize correctness, trust, and usability over feature count.
