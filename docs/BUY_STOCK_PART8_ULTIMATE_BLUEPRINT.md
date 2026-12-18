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
