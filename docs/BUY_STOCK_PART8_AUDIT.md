# Buy & Stock — Part 8 implementation audit

**Branch:** `feat/buy-stock-tab`  
**Pull request:** #479  
**Audit date:** 2026-12-18  
**Scope:** Source-level audit of the consolidated branch. This is not a production verification.

## Verified implementation present in source

| Area | Evidence | Status |
|---|---|---|
| Part 2 procurement foundation | `supabase/migrations/20261217130000_main_workspace_procurement_supplier_po_hardening.sql`, `workspace-supplier-portal`, Inventory & Procurement tab | Approved-supplier PO creation, multi-line orders, idempotency and partial receiving are present. |
| Part 3 stock counts | `WorkspaceInventoryCounts.jsx`, stock-count migration and tests | Count lifecycle, manager approval and stale-snapshot protection are present in source. |
| Part 4 traceability and quality | serial traceability, `WorkspaceBatchQualityControls.jsx`, quality migration/test | Serial/batch traceability and audited quarantine/recall/reject/release controls are present in source. |
| Part 5 warehouse execution | `WorkspaceWarehouseLogistics.jsx`, warehouse migration/test | Bins, putaway, bin movement, reservations and dispatch controls are present in source. |
| Part 6 intelligence | `src/lib/inventory-intelligence.js` and tests | Deterministic advisory recommendations; purchase-order creation remains a human action. |
| Part 7 integration | `src/global/tests/buy-stock-part7-integration.test.mjs` | Source-contract coverage for integrated sections and key RPC/UI safeguards. |
| Part 8 workspace propagation | `IndiaPart4Tab.jsx` and Part 7 integration test | Resolved Main Workspace identity is passed to counts, quality, intelligence and warehouse panels. |
| Part 8 parent data pagination | `IndiaPart4Tab.jsx` and Part 7 integration test | Seven parent sources use workspace-filtered 1,000-row range pagination; the former 500-row cap is removed. Data is still accumulated in browser memory. |
| Supplier returns | `WorkspaceSupplierPurchaseReturns.jsx`, Part 8 supplier-return migration and integration script | Workspace-scoped, idempotent returns, receipt quantity guard, stock movement, audit event and UI history. Credit-note reference is evidence only; payable settlement remains in accounting. |
| PO approval and revision | `WorkspaceProcurementGovernance.jsx`, `20261218170000_main_workspace_procurement_governance.sql` | New POs default to pending approval; admin-configurable workspace-currency thresholds fast-track low-value orders; receiving is blocked for orders requiring approval; approved snapshots and lines are frozen while receipt quantity updates remain allowed; revision requests can be resubmitted with optimistic revision checks. |
| Supplier quotation capture | Procurement control centre and Part 8 governance migration | Approved-supplier quote capture stores currency, item quantity, unit price, tax, lead time and terms; comparison register displays captured quotes without FX conversion. |
| Supplier bill match | Procurement control centre and Part 8 governance migration | Records PO total, net received value and pre-tax supplier bill subtotal; flags currency/amount variances and supports idempotent retries. This is an aggregate procurement control, not line-level tax reconciliation or an accounting posting. |
| Governance regression coverage | `supabase/tests/main-workspace-procurement-governance.integration.sql`, `scripts/part8-supplier-purchase-returns-migration-test.sql` | Migration replay script includes runtime checks for the pending-receipt gate, approval snapshot immutability, quote decisions, bill matching, revision resubmission and approved-line immutability. |
| Read-only Inventory API v1 | `supabase/functions/inventory-api-v1/index.ts`, `WorkspaceInventoryApiAccess.jsx`, API migration and docs | Admin-issued workspace-scoped keys are SHA-256 hashed, one-time displayed and revocable; scopes separate stock and PO reads; edge endpoint uses key validation, per-key 120/minute rate limit and cursor pagination. No write endpoints. CI migration replay and Deno entrypoint type-check are configured. |
| Branch reconciliation | GitHub compare `main...feat/buy-stock-tab` | `ahead_by=90`, `behind_by=0`; merge base equals current `main` SHA `1e3c6045396c95d1a6d9535f45afdae3f5188983`. |

## Remaining Part 8 implementation gaps

These are not claimed as delivered:

1. Multi-step approval routing and approval separation-of-duties policy. Configurable fast-lane thresholds, approval-required toggle, revision resubmission and rejection/cancellation are implemented.
2. Quote status decision workflow (shortlist/accept/reject), true side-by-side comparison, and FX normalization. Quotes are currently displayed with their explicit currency to avoid false cross-currency comparisons.
3. Bill-line matching, tax reconciliation and a dedicated variance-resolution workflow. Current matching compares aggregate PO value, received value and declared bill total.
4. Supplier returns, credit-note linkage and auditable disposition.
5. Server-side aggregation/cursor pagination for very large tenants; browser-side range pagination still accumulates parent records in memory.
6. Signed/replay-safe outbound webhooks and ERP/POS-specific adapters. A read-only v1 API and scoped API credentials now exist; write scopes are intentionally not exposed.
7. Enterprise multi-entity/delegated facility permissions beyond the existing workspace membership model.
8. Repeatable high-volume/concurrency benchmarks, cross-tenant security tests, import dry-runs and backup/restore drills.
9. Full Parts 1–7 acceptance trace to exact source history, migration replay evidence and authenticated end-to-end browser tests.

## Current verification snapshot

- Part 8 governance migration replay is included in `scripts/part8-supplier-purchase-returns-migration-test.sql` and the dedicated CI job.
- Latest branch commit: `7ba9b4aa1a670e2513feabb442a21b4b8069b26f` (refresh this value after any subsequent edit).
- Latest branch commit at this audit edit: `a5114557d2517ce9247945cc20a14765109d9200`.
- GitHub Actions runs are queued/pending for the current branch head; exact-head green results are still required.
- In that run, the Part 4 and Part 5 migration test steps had completed successfully; the corresponding jobs had not yet fully completed at the time of the snapshot.
- Build and global test steps had completed successfully up to the in-progress job steps shown by GitHub; the overall CI result was not yet final.
- The branch is a proposal only. No production migration, production data mutation, Edge Function deployment or PR merge was performed.

## Acceptance rule

Part 8 is complete only when the remaining in-scope workflows above are implemented with workspace-safe server-side authorization, additive migrations, regression/integration tests, and successful checks on the exact final PR head. Performance, availability, certification and customer-readiness claims require separate measured evidence.
