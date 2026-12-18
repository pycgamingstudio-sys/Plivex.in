# Buy & Stock — Part 8: Ultimate Enterprise Completion Blueprint

**Consolidation branch:** `feat/buy-stock-tab`  
**Current foundation:** Parts 1–7, subject to exact-head revalidation and reconciliation with `main`  
**Purpose:** Close the remaining operational, financial, control, usability and verification gaps in the existing Main Workspace Inventory & Procurement experience. This is a delivery blueprint, not a claim that the listed capabilities already exist.

## 1. Product and architecture rules

1. Keep one Inventory & Procurement workspace experience. Extend existing sections and records; do not create a second inventory, procurement, supplier, warehouse, stock ledger or analytics module.
2. Reuse existing Main Workspace tables, RPCs, Edge Functions, audit events and ledgers only after confirming their schema, workspace semantics and authorization are compatible.
3. Every read and write must be scoped to the authenticated Main Workspace. Derive actor identity from `auth.uid()`; never trust browser-supplied user or workspace identity as authorization.
4. Enforce role checks server-side. UI hiding is not authorization. Sensitive transitions require explicit approval, reason capture, idempotency and immutable audit evidence.
5. Preserve existing India and international country-workspace behavior. Do not infer tax, currency, statutory compliance or country support. Country-specific rules must fail closed when unsupported.
6. Do not silently rewrite historical purchase orders, receipts, stock balances or movement history. Use additive, backward-compatible migrations and explicit correction workflows.
7. No automatic purchasing, payment execution, supplier onboarding approval, stock adjustment, recall closure or irreversible action without the existing authorized confirmation/approval path.
8. No fabricated supplier scores, demand, costs, tax, stock, service levels or forecast confidence. Show source, period, sample boundary and uncertainty.
9. No production migration, live data mutation, secret change, Edge Function deployment or production release as part of implementation unless separately and explicitly authorized.
10. Maintain accessible responsive UI, keyboard operation, clear loading/empty/error/success states and consistent behavior on mobile and desktop.

## 2. Mandatory first step — Parts 1–7 and repository reconciliation

Before adding workflows:
- Reconstruct Part 1 from the actual repository history and current code; record exact files, behavior, dependencies and tests. Do not infer its contents from the later parts' summaries.
- Audit Parts 2–7 against the current branch, their PR diffs, migration order, RPC definitions, UI integration and CI evidence.
- Reconcile the known divergence between `feat/buy-stock-tab` and `main`, including the Part 4 migration-test file present on `main`. Preserve both intended test coverage and avoid overwriting newer main changes.
- Verify that each migration has a deterministic clean-database replay path and that all required migrations are included in the correct order.
- Inspect every browser-facing query and mutation for RLS, role checks, workspace-composite relationships and service-only table exposure.
- Produce a capability matrix: implemented and verified; implemented but verification incomplete; missing; intentionally out of scope. Attach file/RPC/migration/test references to each row.

**Gate A:** No new Part 8 feature work until the audit identifies the canonical existing path for every proposed workflow and the branch/main reconciliation plan is reviewed by automated checks.

## 3. Procurement lifecycle completion

### 3.1 Purchase order governance
- Add configurable, auditable approval thresholds and approval routing based on authorized workspace policy and role.
- Support draft, submitted, approved, rejected, revision-requested, partially received, completed and cancelled states with legal transition rules.
- Freeze the approved order snapshot. Material edits after approval must create a revision with a reason and re-approval; never mutate the approved history in place.
- Prevent self-approval where policy disallows it; record approver, timestamp, decision and reason.
- Keep idempotent creation and retry behavior. Duplicate submissions must not create duplicate orders.

### 3.2 Supplier quotation and comparison
- Capture multiple supplier quotations against a purchase request or stock requirement.
- Compare normalized item, quantity, unit, currency, validity, delivery estimate, freight/other charges and quote evidence.
- Make quote selection a human decision with recorded rationale; do not auto-select a supplier based on an opaque score.
- Convert an accepted quote into the existing PO draft while preserving the quote reference and snapshot.

### 3.3 Supplier bill and three-way matching
- Add supplier bill capture against the approved PO and actual goods receipts.
- Match supplier, item, unit, quantity, unit price, tax fields and totals against PO and receipt evidence.
- Support configurable tolerances and explicit exception queues for quantity, price, tax, duplicate bill and missing receipt differences.
- Block bill approval/payment eligibility while mandatory discrepancies remain unresolved.
- Record who resolved each exception, why, and which evidence was used.
- Keep payment execution outside this workflow unless a separately authorized existing payment integration supports it.

### 3.4 Amendments, cancellation and supplier returns
- Define controlled PO amendment/cancellation rules, including partially received orders.
- Ensure cancellation cannot erase received quantities or historical commitments.
- Link supplier returns to original receipt/batch/serial and the relevant supplier bill/credit note.
- Track return request, inspection, disposition, dispatch evidence, supplier acknowledgement and credit-note status.
- Prevent returned, recalled, quarantined or rejected stock from becoming available through a UI-only status change.

## 4. Receiving, traceability and quality completion

- Strengthen receiving against the approved PO: partial receipts, over-receipt tolerance, damaged/short/extra quantities, duplicate scans and receiving evidence.
- Preserve the existing batch/lot and serial traceability source of truth. Enforce unique serial identity in the correct workspace/product context where the product model requires it.
- Provide forward and backward trace: supplier/PO/receipt to current bin/customer dispatch, and affected batch/serial to all linked movements and documents.
- Support quality inspection templates or recorded inspection checkpoints where product category requires them; store results and evidence, not just a pass/fail label.
- Add controlled non-conformance disposition: release, rework, return-to-supplier, scrap or continued hold, each with role, reason and audit record.
- A recall must identify affected stock locations and linked outbound records; closure requires documented disposition and authorized sign-off.
- Expiry handling must be consistent across availability, reservation, picking, dispatch, transfer and reporting. UI labels alone are insufficient.
- Define FEFO/FIFO picking policy only where the item has valid lot/expiry data and the workspace explicitly enables the policy. Never silently reorder or allocate stock.

## 5. Stock ledger, reservations and reconciliation

- Document one canonical stock quantity model: on-hand, allocated/in-bin, reserved, available, quarantined, in-transit and damaged/non-sellable. Define formulas and prevent double subtraction.
- Reconcile warehouse/bin balances against the authoritative stock ledger and expose discrepancies for review.
- Add controlled stock adjustment reasons, evidence, approval thresholds and immutable before/after movement records.
- Ensure reservation lifecycle covers create, amend, release, expiry/timeout policy, partial fulfilment, cancellation and idempotent retry.
- Prevent concurrent dispatch, transfer, receipt and count approval from overselling or overwriting balances; use transaction locks/constraints and stale-state checks.
- Extend cycle counts to blind counts, recount/dispute, variance thresholds, approval segregation and count freeze/snapshot semantics where appropriate.
- Provide a documented correction path for legacy inconsistencies; never directly edit immutable ledger history.
- Validate unit-of-measure conversions and fractional quantities. Disallow incompatible or missing conversions rather than assuming units are interchangeable.

## 6. Warehouse operations and fulfilment

- Complete receiving-to-putaway, replenishment, picking, packing, staging, dispatch and transfer hand-off as connected states using the existing bin and movement model.
- Support pick lists tied to source orders/reservations, partial picks, substitutions only when policy permits, short-pick reasons and scan/confirmation evidence.
- Enforce bin capacity and item/bin restrictions only where capacity and restrictions are configured with validated units.
- Support inter-warehouse transfer lifecycle: requested, approved if required, dispatched/in-transit, received, short/damaged discrepancy and closed.
- In-transit stock must not appear as available at the destination before receipt confirmation.
- Add shipment/carrier/tracking references as evidence fields; do not claim live carrier tracking without a connected provider.
- Keep quarantine and inactive bins blocked from normal putaway/picking/dispatch; enforce the rule server-side.
- Provide operational queues for overdue receiving, pending putaway, pick exceptions, in-transit transfers and dispatch exceptions.

## 7. Supplier master and performance evidence

- Review supplier create/update/approval lifecycle and ensure only authorized users can approve or deactivate a supplier.
- Preserve supplier identity, workspace ownership, contacts, payment terms and tax identifiers with appropriate access boundaries.
- Prevent deletion where purchase history exists; use deactivation and retain historical snapshots.
- Derive supplier performance only from verified records: on-time delivery denominator, accepted/rejected receipt quantities, unresolved discrepancies and documented returns.
- Display sample size, measurement window and missing-data caveats. Do not invent star ratings, creditworthiness or external quality claims.
- Add supplier document expiry/compliance status only when evidence and country-specific requirements are configured; no blanket compliance claim.

## 8. Costing, valuation and financial controls

- Define supported valuation methods explicitly and validate whether existing data supports them before displaying a valuation as authoritative.
- Separate purchase price, discounts, freight, duties, landed cost, tax and recoverable tax. Do not silently treat tax as inventory cost.
- If weighted-average or FIFO costing is implemented, calculate it transactionally from traceable receipt/issue history and test returns, reversals, partial receipts and currency precision.
- Show valuation method, currency, effective date, source coverage and whether figures are estimated or ledger-derived.
- Reconcile PO totals, received value, supplier bills, credit notes and inventory value without double counting.
- Country tax handling must use the existing verified tax engine and applicable country configuration; unsupported or ambiguous tax cases must remain unresolved for human review.
- Never post accounting journals or initiate payments unless an existing authorized integration and approval process is explicitly in scope.

## 9. Intelligence, alerts and reporting

- Replace silent 500-row truncation as the basis for enterprise reporting. Use server-side pagination/aggregation or clearly scoped date-filtered queries with completeness metadata.
- Forecasts must show input period, data coverage, method, assumptions, confidence/limitations and missing history. Do not present a deterministic heuristic as AI.
- Add configurable alerts for low stock, expiry, overdue PO, pending approvals, receipt variance, unresolved supplier bills, recall and transfer delays.
- Alerts must be deduplicated, workspace-scoped, acknowledgeable and auditable; delivery channels require verified configuration and opt-in.
- Reports should reconcile to source records and expose filters, date range, currency and export timestamp.
- CSV/export must be permission checked, formula-injection safe and avoid leaking another workspace's records.
- Add drill-through from every KPI to the underlying authorized records. A dashboard number without explainable source rows is not accepted.

## 10. UX, reliability and accessibility

- Keep the existing tab and navigation structure unless an audited usability issue requires a minimal change.
- Add consistent search, filters, sorting, pagination, empty states and refresh/error recovery to high-volume registers.
- Preserve unsaved user input on transient refresh/network errors where safe; never imply a failed save succeeded.
- Show operation state and prevent accidental duplicate clicks while preserving idempotent retry.
- Use clear labels for draft versus saved, submitted versus approved, received versus invoiced, reserved versus available, and estimated versus verified.
- Test narrow mobile layouts, keyboard navigation, focus management, screen-reader labels and accessible status announcements.
- Avoid hiding critical failures in console logs or generic success banners.

## 11. Security, privacy and audit requirements

- Threat-model every new RPC, Edge Function, table, view and export.
- Verify RLS and grants with anonymous, authenticated low-privilege, storekeeper, manager, admin and service-role test identities.
- Reject cross-workspace IDs even when a caller guesses a valid UUID.
- SECURITY DEFINER functions must use a safe search_path, minimal grants, explicit actor/role checks and validated arguments.
- Append-only audit events must capture actor, action, entity, reason, timestamp and relevant before/after snapshot or stable hash without leaking secrets.
- Protect supplier banking/tax/contact data by least privilege; never expose unnecessary fields to storekeepers or public clients.
- Validate file type, size, ownership and private storage access for quote, bill, inspection and return evidence.
- Add rate/size bounds and idempotency for externally reachable operations.

## 12. Required test and release gates

### Automated tests
- Unit tests for calculations, unit conversions, costing, state transitions, tolerances and forecast boundaries.
- SQL migration replay from a clean disposable PostgreSQL database, including upgrade compatibility and rollback/forward strategy where applicable.
- RLS/privilege tests across roles and cross-workspace adversarial cases.
- RPC integration tests for idempotency, concurrent writes, stale snapshots, partial receipts, partial fulfilment, reversals and duplicate requests.
- Browser tests for each critical user journey and role, not only static source assertions.
- Regression tests for existing India and supported international workspace behavior.
- Accessibility and responsive smoke tests for the main workflows.

### Critical end-to-end journeys
1. Approved supplier → quotation comparison → PO draft → approval → partial receipt → remaining receipt → supplier bill → three-way match → exception resolution.
2. Receipt → batch/serial identification → quality hold → authorized release or return → traceability lookup.
3. Stock reservation → bin pick → partial dispatch → fulfilment → reservation balance reconciliation.
4. Inter-warehouse transfer → in-transit state → destination receipt → discrepancy resolution.
5. Cycle count → recount/dispute → manager approval → ledger adjustment → reconciliation report.
6. Supplier return → linked receipt/batch → dispatch evidence → supplier credit-note reconciliation.
7. Cross-workspace attack attempts against every new read/write path must fail.
8. Network retry/double-click/concurrent action must not duplicate a PO, receipt, movement, bill or approval.

### CI merge gate
- Run global tests, focused tests, lint, typecheck, standard build, unified build, migration replay, security checks and browser smoke on the exact final head SHA.
- Re-run CI after every code or migration change. A green run on an earlier SHA does not count.
- Review all changed files, migration order, generated artifacts, secrets and production-impacting changes.
- Confirm the branch contains the latest intended `main` changes and has no unresolved conflict.
- Create a concise acceptance report listing each criterion as PASS, FAIL or NOT RUN with evidence. No blanket PASS if any required gate is missing.

## 13. Explicit exclusions unless separately authorized

- No production deploy, production database migration or live inventory mutation.
- No automatic PO submission, supplier payment, payroll/accounting posting or irreversible stock correction.
- No unverified carrier, tax, banking, supplier-credit or compliance integrations.
- No replacement of existing modules, no duplicate data source and no unrelated UI redesign.
- No claim of full statutory or country coverage without country-by-country verification.

## 14. Definition of Part 8 completion

Part 8 is complete only when:
- Part 1–7 audit and branch/main reconciliation are evidenced.
- Every in-scope workflow above is either implemented and tested, or explicitly removed from scope with a documented reason and owner acceptance; no missing workflow is quietly labelled complete.
- Every new mutation is authorized, workspace-scoped, idempotent where retryable, auditable and transactionally safe.
- Critical end-to-end journeys and role/cross-workspace tests pass.
- Exact-head CI is green and the changed-file/migration review is clean.
- The progress document records actual delivered behavior, limitations, test evidence, exact SHA and release boundary.
- No production rollout is implied by repository CI.

**Status at creation:** Blueprint only. The sections above are requirements and acceptance criteria, not implemented-feature claims.


---

# Part 8 Expansion — Universal Wholesale-to-Enterprise Stock Platform

## 15. Product ambition and customer tiers

Part 8 must deliver one coherent product that scales by configuration and capability, not separate disconnected editions.

### 15.1 Micro and small wholesalers
- A first-time shop owner must be able to set up products, units, suppliers, opening stock and one location through a guided setup.
- Fast everyday actions: barcode/QR scan where supported, quick receive, quick sale/issue, stock transfer, purchase reorder and stock lookup.
- Bulk import with column mapping, preview, duplicate detection, validation errors and reversible staging before commit.
- Keyboard-first workflows for desktop operators and touch-friendly workflows for phones.
- Simple language by default; advanced controls appear when the user's role and workflow require them.
- A compact daily work queue: items to reorder, receipts to verify, orders to pick, discrepancies to resolve and approvals waiting.
- Minimize repeated typing with saved supplier/item defaults, recent selections and safe templates. Never silently reuse a price, tax or unit where it could change financial meaning.

### 15.2 Growing distributors and multi-branch businesses
- Multi-warehouse, multi-branch and multi-legal-entity visibility with explicit permissions and consolidated views.
- Inter-branch replenishment, stock-in-transit, transfer approvals, branch-level reorder policy and shared supplier catalogs.
- Central procurement with branch-specific receiving and controlled local purchasing.
- Cross-location availability with clear reservation and transfer lead-time semantics.
- Configurable approval matrix by amount, category, branch, risk and role.
- Consolidated reporting with drill-down to the source branch, warehouse, bin and transaction.

### 15.3 Large enterprise and high-volume operators
- High-volume catalog, transaction and warehouse support through server-side pagination, indexed search, aggregation and bounded APIs.
- Multiple facilities, zones, aisles, racks, bins, staging areas, docks and virtual locations.
- High-throughput inbound/outbound workflows, wave/batch picking, pick-path optimization, packing stations and dispatch manifests where supported by measured operational needs.
- Configurable ownership and segregation across business units, legal entities, regions and facilities.
- Enterprise audit exports, retention controls, approval segregation, incident traceability and administrative access review.
- Integration-ready architecture for ERP, accounting, e-commerce, marketplaces, POS, shipping, barcode/RFID devices and partner systems.
- Enterprise onboarding must include data migration validation, mapping sign-off, reconciliation, role setup, integration testing and rollback plan.

**Tier principle:** Do not artificially limit core data integrity, security, auditability or workspace isolation by plan. Any commercial plan limits must be transparent, enforced server-side and must not corrupt or hide customer data.

## 16. Enterprise inventory ownership and multi-tenant boundaries

- Keep each Main Workspace as the authoritative tenant boundary. A customer's stock is owned by that workspace; Plivex must never pool or expose inventory across unrelated customers.
- Support multiple legal entities and locations under the workspace only through explicit entity/location records and permission rules.
- Distinguish owned stock, consignment stock, customer-owned stock, supplier-owned stock, third-party logistics stock and stock held on behalf of another party. Each ownership model needs explicit business rules before implementation.
- Distinguish physical location from financial ownership, custody, availability and reservation. A stock item can be physically present but not owned or sellable by the workspace.
- Record custody hand-offs and evidence for third-party/consignment arrangements.
- For shared facilities or 3PL-like operations, enforce tenant partitioning at every API, database query, report, export, file and event. Facility operators may receive narrowly scoped delegated access without gaining ownership of customer data.
- No cross-customer stock pooling, marketplace visibility or shared supplier intelligence by default. Any future opt-in data sharing requires explicit consent, purpose limitation and revocation.
- Define data export, customer offboarding, retention and deletion behavior without breaking legally required audit history.

## 17. Inventory execution engine and speed objectives

Treat speed as a measured outcome, not a slogan.

### 17.1 Workflow design
- Optimize the common path: scan/search item → verify identity and unit → enter quantity → confirm location → save → show authoritative result.
- Support barcode and QR identifiers with duplicate/conflict detection; design an adapter boundary for supported scanners, not a claim that every device is compatible.
- Provide bulk receiving, bulk transfer, bulk count and bulk import with row-level validation and a final confirmation summary.
- Use background processing for large imports/exports and long-running reconciliation, with visible progress, retry safety and downloadable error reports.
- Use optimistic UI only when the pending state is clearly labelled and reconciled with the server response. Never show an uncommitted stock quantity as final.
- Provide offline-tolerant capture only for explicitly designed workflows. Queue local drafts, show sync state and resolve conflicts; never permit offline actions to bypass approval, stock availability or authorization.
- Make search tolerant of SKU, barcode, supplier code and product name, with exact-match preference and clear ambiguity resolution.

### 17.2 Measurable performance objectives
Set and measure targets under documented test hardware, data volume and concurrency; adjust targets after baseline profiling:
- Common stock lookup: p95 under 500 ms at the agreed benchmark load.
- Standard single-item receive/transfer/count save: p95 under 1 second excluding poor client network latency.
- Common list/search first page: p95 under 1 second with server pagination and indexed filters.
- No silent 500-row cap in reports or operational registers; completeness must be explicit.
- Large imports/exports must be asynchronous, resumable where feasible and idempotent.
- Load-test representative small, mid-market and enterprise datasets, including concurrent users and peak receiving/dispatch windows.
- Publish benchmark methodology and measured results internally; do not advertise a multiplier until comparative evidence exists.

## 18. Professional UI/UX system

### 18.1 Information architecture
- One Buy & Stock home with role-aware work queues and navigation to existing procurement, inventory, warehouse, supplier, quality, reporting and settings capabilities.
- Avoid duplicate pages for the same entity. Product, supplier, purchase order, receipt, stock movement, warehouse and batch/serial each need one canonical detail view.
- Detail views should use consistent tabs or sections: Overview, Activity/Audit, Documents/Evidence, Related records and permitted Actions.
- Provide breadcrumbs, contextual actions and clear back-navigation for deep workflows.
- Global search must return only records the current user is authorized to view.

### 18.2 Work surfaces
- **Operations dashboard:** actionable exceptions and work queues, not decorative KPI cards.
- **Fast register:** dense but readable tables, sticky key columns where useful, saved filters, sorting, pagination, bulk actions and export permissions.
- **Item detail:** identity, units, ownership, stock by location, reservations, movements, batches/serials, suppliers, reorder settings and documents.
- **Warehouse view:** location hierarchy and bin-level stock with clear available/reserved/quarantined/in-transit distinctions.
- **Procurement workspace:** requests/quotes/POs/receipts/bills linked in one lifecycle timeline.
- **Exception center:** discrepancies, approvals, quality holds, stock mismatches, failed syncs and overdue tasks with owner, severity, evidence and resolution path.
- **Analytics:** filterable and explainable reports with drill-through to authorized source records.

### 18.3 Interaction quality
- Use consistent status vocabulary and state transitions across cards, tables, detail pages and notifications.
- Show inline validation beside the affected field, explain how to fix it and preserve safe form input after recoverable errors.
- Confirm irreversible or high-impact actions with the consequence, affected quantity/records, reason and approver requirement.
- Avoid modal overload; use inline editing for safe fields and focused confirmation for consequential actions.
- Every loading, empty, partial, stale, offline, permission-denied and failure state must have a designed experience.
- Support keyboard navigation, visible focus, screen-reader semantics, accessible contrast, scalable text and reduced motion.
- Responsive design must prioritize the actual task on each device: scan/receive/lookup on mobile; bulk review, reconciliation and administration on desktop.
- Provide localization-ready labels, dates, number formats, currencies and units. Do not translate stored identifiers or alter financial precision.

## 19. Integration and extensibility layer

- Define versioned API contracts for products, suppliers, purchase orders, receipts, stock balances, reservations, transfers and movements.
- Use scoped API credentials, least privilege, rotation/revocation, rate limits, audit events and clear error contracts.
- Webhooks must be signed, retryable, deduplicated and ordered or versioned so consumers can detect gaps.
- Use idempotency keys for externally retried writes; expose stable external references for ERP/e-commerce mapping.
- Provide import/export templates and mapping tools for common ERP/POS/e-commerce data without claiming certified integrations.
- Add connector health, last successful sync, lag, failed records and replay controls. Replay must not duplicate financial or stock events.
- Separate integration adapters from the canonical stock ledger. External systems cannot write arbitrary balances directly.
- Support event/outbox patterns where needed so committed stock movements and outbound events remain consistent.
- Document API versioning, deprecation policy, pagination, filtering, webhook security and sandbox/test environment expectations.
- No integration may bypass workspace permissions, approvals, tax configuration or audit history.

## 20. Enterprise reliability, governance and observability

- Define service objectives for availability, latency, data durability, recovery and support response only after infrastructure capability is measured and operational ownership exists.
- Add structured logs, traces and metrics with correlation IDs across UI, API, RPC, Edge Functions, database and integration jobs.
- Monitor queue depth, job age, failed retries, webhook delivery, database saturation, lock contention and slow queries.
- Establish backup/restore validation, disaster recovery objectives, incident runbooks and tested recovery exercises before enterprise reliability claims.
- Use safe deployment practices: additive migrations, compatibility windows, feature flags where justified, staged rollout and rollback plans.
- Provide admin audit for role changes, API key creation/revocation, export activity and sensitive record access where appropriate.
- Ensure observability data does not leak customer stock, supplier banking data, secrets or personal information.
- Define support diagnostics that customers can share without exposing other workspaces or confidential records.

## 21. Data migration and enterprise onboarding

- Provide a guided onboarding checklist for company profile, entities, warehouses, units, products, suppliers, opening balances, users, roles and integrations.
- Import into a staging area first. Validate duplicates, invalid units, negative quantities, unknown warehouses, missing ownership and conflicting identifiers.
- Generate a reconciliation report: source row count/value/quantity versus accepted, rejected and transformed records.
- Require customer review and explicit sign-off before opening balances become operational stock.
- Preserve source-system identifiers and import batch references for traceability.
- Support repeatable dry runs and safe re-import without duplicate creation.
- Provide an onboarding completion report with unresolved exceptions, data coverage and limitations.
- Do not promise zero-downtime migration or automatic mapping without a proven migration design for the source system.

## 22. Commercial readiness and customer trust

- Demonstrate real workflows with synthetic demo tenants clearly labelled as demo; never mix demo records with customer production data.
- Make plan limits, user roles, API usage, storage, retention and support commitments transparent.
- Provide customer-facing audit exports and data portability appropriate to permissions and legal obligations.
- Document security controls, subprocessors, data residency options if actually supported, incident communication and privacy practices.
- Do not claim certifications, compliance, uptime, enterprise references or marketplace integrations until independently evidenced.
- Provide a clear path from a small single-location workspace to multi-warehouse enterprise operations without forcing a re-platform or duplicate module.

## 23. New acceptance gates for the expanded ambition

### Customer-segment acceptance
- A small wholesaler can set up a catalog, import stock, receive goods, find available stock and create a reorder without specialist training.
- A distributor can operate multiple warehouses and branches with controlled transfers, approvals and consolidated reporting.
- An enterprise test tenant can handle large catalogs, high transaction volume, concurrent operators, integrations and auditable administration within measured benchmark limits.
- A delegated facility operator cannot see or mutate another tenant's records outside explicit assigned scope.

### Scale and safety acceptance
- Benchmark datasets and concurrency profiles are documented and repeatable.
- Load tests cover peak inbound, outbound, search, reporting, imports and webhook bursts.
- Concurrency tests prove no negative/duplicated stock from competing reservations, picks, receipts, transfers or adjustments.
- Cross-tenant penetration tests cover UI, APIs, exports, files, background jobs, webhooks and analytics.
- API/webhook contract tests prove idempotency, version compatibility and replay safety.
- Restore drills and migration dry runs produce evidence before enterprise reliability claims.
- Accessibility and responsive tests cover the highest-frequency workflows.

### Product-quality acceptance
- Every role sees a focused home and only permitted actions.
- Critical workflows can be completed with keyboard and touch where relevant.
- Every KPI and stock number drills into authorized source records and states its meaning.
- No silent data truncation, hidden sync failure, fake forecast confidence or misleading success state.
- Performance claims are published only after repeatable benchmark evidence.

**Expanded status:** These are additional Part 8 requirements and acceptance criteria. They are not implemented capabilities, customer commitments, certifications or measured performance claims.
