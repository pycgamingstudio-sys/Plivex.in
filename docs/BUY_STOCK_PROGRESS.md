# Buy & Stock — Part 1: Existing Tab Audit

**Audit date:** 2026-12-17  
**Baseline:** `main` at `280aed3740da593efe01692c3afe6d5f27105d9e`  
**Audit type:** Source-level architecture, UI, data-flow, migration, authorization and test-inventory review.  
**Release status:** Audit only. No runtime code, database schema, production data, secrets, deployment configuration or production services changed.

## 1. Scope and architecture guardrails

Buy & Stock is the `stock` group in `src/lib/moduleRegistry.js`. Its registered capabilities are Purchases & expenses, Purchase orders, Suppliers, Goods receipt, Stock, Warehouses & transfers, and Serial tracking.

The active product is the authenticated **Main Workspace**. The retired standalone Global Workspace UI in `src/global/GlobalApp.jsx` and its `GlobalPart4Panel` must not be used as the implementation target. The `src/global/` domain folder remains active for shared country, currency, localization and tax logic. Historical `global_*` schema/function names must be classified by their actual call sites, not renamed or removed by assumption.

The existing branch `feat/buy-stock-ultimate` is already used by an open People & Work PR. Buy & Stock work is therefore isolated on `feat/buy-stock-part1-audit`; no shared branch was repurposed.

## 2. Active UI and route map

| Capability | Registry entry / route | Active UI owner | Initial finding |
|---|---|---|---|
| Purchases & expenses | `expenses` / `/workspace/purchase` | `src/components/dashboard/PurchaseTab.jsx` | Expense register and status handling; not a complete purchasing workflow. |
| Purchase orders | `purchaseOrders` / `/workspace/warehouses` | `src/components/dashboard/IndiaPart4Tab.jsx` | Purchase-order subtab in the warehouse workspace. |
| Goods receipt | `receipts` / `/workspace/warehouses` | `IndiaPart4Tab.jsx` | Receipt workflow against an existing PO, including batch/expiry input. |
| Stock | `stock` / `/workspace/stock` | `src/components/dashboard/StockTab.jsx` | Product/stock catalogue, quantity, units, SKU/barcode, variants, low-stock threshold and private product photos. |
| Warehouses & transfers | `inventoryWorkspace` / `/workspace/warehouses` | `IndiaPart4Tab.jsx` | Warehouse, transfer and movement-history subtabs. |
| Suppliers | `suppliers` / `/platform/operations/supplier-portal` | Supplier portal route and related backend | Supplier onboarding/portal is not the same UX as a supplier master selector embedded in PO creation. |
| Serial tracking | `serial` / `/platform/inventory/serial-traceability` | `src/components/workspace/WorkspaceSerialTraceability.jsx` | Separate serial register and lifecycle controls. |

The route composition is in `src/App.jsx`; `HomeGate` and `Dashboard` mount the existing dashboard tabs. Do not add another inventory implementation or extend `src/components/global/GlobalPart4Panel.jsx` as a shortcut.

## 3. Existing backend and data foundations

### Main Workspace procurement and inventory

The existing Main Workspace migration lineage includes:

- `202611160003_india_part4_warehouse_crm_purchase.sql`: warehouses, stock warehouse association, movement history, purchase orders/items, receipts and receipt items.
- `202611160004_india_part4_transactional_rpcs.sql`: transactional purchase-order, receipt and transfer operations; batch support; idempotency/fingerprint safeguards; warehouse/stock relationship constraints.
- `20261123032619_main_workspace_inventory_serial_traceability.sql`: serial units, serial lifecycle events, workspace-scoped uniqueness, RLS denial of direct client table access, and authenticated role-checked RPCs.
- Additional later Main Workspace migrations extend inventory, accounting, approvals and related capabilities. Applied migration history is immutable; all future schema work must be additive.

### Existing operation contracts observed

- PO creation uses `india_part4_create_purchase_order`.
- Goods receipt uses `india_part4_receive_purchase_order` with an idempotency key and line-level quantities/batch/expiry.
- Warehouse transfer uses `india_part4_transfer_stock` with an idempotency key.
- Serial registration/list/update use `main_workspace_register_inventory_serials`, `main_workspace_list_inventory_serials` and `main_workspace_update_inventory_serial`.
- The standard Stock and Expenses UI uses the shared `src/lib/stores.js` record mappers; stock and expenses have database mappings rather than being assumed to be browser-only data.
- Supplier portal orders are exposed through dedicated portal code and Edge Functions; supplier portal visibility is not proof that purchase-order creation is linked to a canonical supplier record.

## 4. Security and data integrity observations

Positive foundations already present:

1. Main Workspace records are scoped by `workspace_id`; workspace authorization uses existing role helpers/RLS and authenticated server-side RPCs.
2. Purchase order and receipt schemas use workspace-aware foreign keys and bounded quantities.
3. Receipt and transfer operations use idempotency keys to reduce duplicate writes on retry.
4. Serial tables are not directly accessible to anon/authenticated clients; approved operations are exposed through role-checked functions.
5. Serial lifecycle transitions validate allowed state changes and require an issued invoice before marking a serial sold.
6. The repo explicitly requires additive migrations and prohibits production changes without the appropriate release process.

Items requiring focused verification during implementation (not assumed defects):

- Confirm every purchase, receipt, transfer, adjustment and invoice stock mutation writes one consistent movement/valuation trail and cannot be duplicated by retry.
- Confirm role matrices for owner/admin, manager, accountant, storekeeper and employee match real operational responsibilities on both UI and server.
- Confirm all stock/warehouse/supplier reads and writes remain scoped to the authenticated Main Workspace, including supplier portal token flows.
- Confirm currency and unit semantics are explicit wherever purchasing cost, landed cost, inventory valuation or cross-currency supplier bills are displayed.

## 5. Gaps and risks to address in later parts

### P1 — Fragmented operational experience

The buyer's journey is spread across the expense page, stock page, warehouse/purchasing workspace, supplier portal and separate serial page. The module registry groups them under Buy & Stock, but the screens do not yet form one coherent procurement-to-pay and inventory-control experience. Part 2 onward should unify entry points and cross-links without breaking stable routes.

### P1 — PO creation is too narrow for larger purchasing teams

The current IndiaPart4Tab PO form state and submit path expose one product line per PO submission. The database supports purchase-order items, but the active UI should be upgraded to a validated multi-line composer, supplier selection, commercial terms, delivery details and clear draft/submit/approval lifecycle. Preserve existing RPC contracts or add compatible server operations.

### P1 — Supplier identity is not yet a first-class PO workflow

The current PO form accepts a supplier name as text. Supplier portal/onboarding functionality exists separately. The next phase must inspect the canonical supplier schema, deduplication rules, tax identity and portal linkage before connecting supplier records to PO headers. Do not create a duplicate supplier table.

### P1 — Procurement lifecycle needs stronger coverage

The visible PO/receipt flow does not yet present a complete end-to-end buyer workflow for RFQ/quotation comparison, approval, order dispatch/acknowledgement, partial receipt exceptions, supplier bill matching, returns/disputes and payment reconciliation. Some related finance/supplier capabilities may exist elsewhere and must be reused after call-site verification rather than duplicated.

### P1 — Expense register and purchasing are conceptually mixed

The module label is “Purchases & expenses”, but the current `PurchaseTab` is an expense register; PO creation is elsewhere. Separate purchase commitments, supplier bills, operating expenses and employee reimbursements in the information architecture while keeping their accounting connections intact.

### P1 — Serial ledger and aggregate stock need explicit reconciliation rules

The serial UI explicitly says serial tracking does not change aggregate stock quantity. The serial migration records serial status/location events separately. This is a valid bounded design only if every serialized receipt, transfer, sale and return is reconciled against the aggregate stock ledger. Later work must define and test that invariant; do not silently alter quantity during serial registration.

### P2 — Scale and usability

- Replace single-line PO entry with a multi-line, keyboard-friendly editor and reusable product/supplier selectors.
- Add robust list search/filter/sort, pagination or server-side cursors for large workspaces; avoid loading unbounded operational history into the browser.
- Improve exception handling for partial receipts, over/under delivery, duplicate supplier invoice references, inactive warehouses and insufficient stock.
- Add stock reservation/available quantity clarity, unit-of-measure consistency, batch/expiry visibility and valuation method transparency.
- Add audit timeline and document attachments where they fit existing storage/security patterns.
- Ensure mobile workflows remain practical for storekeepers and receiving staff as well as desktop purchasing teams.

## 6. Test inventory and verification boundary

Relevant existing test assets include:

- `supabase/tests/part4-security-boundaries.integration.sql`
- `supabase/tests/global-part4-resource-list.integration.sql` (legacy/global-named contract; inspect its actual target before relying on it)
- `supabase/tests/part3-governance-hardening.integration.sql`
- `supabase/tests/global-accounting-part3b.integration.sql`
- `supabase/tests/global-expense-approval-gates.integration.sql`
- `supabase/tests/main-workspace-sales-documents.integration.sql`
- `supabase/tests/main-workspace-party-portals.integration.sql`
- `supabase/tests/main-workspace-accounting-reports.integration.sql`
- Migration replay/rollback and workspace isolation suites.

The audit was performed through repository source and metadata inspection. A local dependency install, browser session, live Supabase role matrix, full migration replay, production data reconciliation, and authenticated real-device test were **not run** in this audit. CI status is not claimed as passed for this audit branch until its workflow actually completes.

## 7. Part 1 conclusion

The Buy & Stock foundation is substantial: stock catalogue, multi-warehouse data, purchase orders, partial goods receipts, transfers, batch/expiry fields, movement history, serial lifecycle, supplier portal, expense persistence and accounting/approval foundations already exist.

The main work is not a ground-up rebuild. It is to consolidate the active Main Workspace experience, close lifecycle and data-integrity gaps, connect canonical supplier/customer/product records across modules, and verify the end-to-end procurement/stock/accounting contracts.

**Next delivery:** Part 2 — Procurement & Purchase. First implementation tasks: supplier master/PO relationship audit, multi-line PO UX, purchase approval lifecycle, receipt exception handling, and purchase-to-bill/accounting integration design. Preserve all existing records and endpoints.

## 8. Source map

- `src/lib/moduleRegistry.js`
- `src/App.jsx`
- `src/pages/Dashboard.jsx`
- `src/components/dashboard/PurchaseTab.jsx`
- `src/components/dashboard/StockTab.jsx`
- `src/components/dashboard/IndiaPart4Tab.jsx`
- `src/components/workspace/WorkspaceSerialTraceability.jsx`
- `src/components/workspace/WorkspaceFulfilment.jsx`
- `src/components/workspace/SupplierOrders.jsx`
- `src/lib/stores.js`
- `src/lib/roles.js`
- `src/lib/workspaceFeatures.js`
- `supabase/migrations/202611160003_india_part4_warehouse_crm_purchase.sql`
- `supabase/migrations/202611160004_india_part4_transactional_rpcs.sql`
- `supabase/migrations/20261123032619_main_workspace_inventory_serial_traceability.sql`
- `supabase/functions/global-part4/index.ts` (legacy Global Workspace compatibility path; not the target for new Main Workspace work)
- `supabase/functions/global-stock-movements/index.ts` (classify by actual caller before reuse)
