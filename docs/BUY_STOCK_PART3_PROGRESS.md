# Buy & Stock — Part 3: Stock Control & Cycle Counts

**Branch:** `feat/buy-stock-part3-stock-controls`  
**Base:** `feat/buy-stock-part2-procurement`  
**Scope:** Main Workspace stock reconciliation workflow, building on the existing immutable movement ledger and count RPCs.

## Delivered
- Adds a workspace- and role-scoped read RPC for stock count registers and their line-level system/count/variance values.
- Adds the Stock Counts & Reconciliation UI to the existing Inventory & Procurement workspace.
- Supports creating a count for an active warehouse, entering and saving physical quantities, submitting complete counts, and manager/admin approval with a required reason.
- Approval uses the existing database transaction which updates stock quantities and captures the resulting stock-count adjustment movements in the inventory ledger.
- Hardens approval against stale count snapshots: it locks all counted stock rows and refuses to post if quantities changed after the count was opened, preventing intervening receipts/sales/transfers from being overwritten.
- Adds workspace-composite warehouse and stock foreign keys as NOT VALID constraints. New writes are protected without forcing an unreviewed migration failure on legacy rows.

## Safety boundaries
- UI does not directly query the service-only count tables.
- Every RPC derives the actor from auth.uid() and checks the caller's Main Workspace role.
- No stock quantity is changed by creating, editing, or submitting a count. Adjustments occur only when an authorized manager/admin approves the submitted count.
- No live database, production data, deployed function, or secrets were changed.

## Verification
- SQL contract regression coverage is included.
- GitHub Actions must pass before this part is considered CI-verified.
- The SQL migration has not been executed against a live or local Supabase database in this environment.
