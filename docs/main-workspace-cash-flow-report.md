# Main Workspace cash-flow report

The cash-flow statement is calculated from **posted Main Workspace journal entries** in the workspace base currency. Draft journals and imported bank-statement rows that have not been posted are excluded.

## Account mapping

Each chart-of-accounts entry has a cash-flow activity classification:

- cash: cash-on-hand and bank accounts included in opening/closing cash.
- operating: customer receipts, supplier/operating payments, tax and working-capital movements.
- investing: fixed-asset and investment movements.
- financing: owner capital, borrowing and financing movements.
- unclassified: visible separately until an admin/accountant assigns the correct activity.

The migration assigns safe defaults to the standard chart accounts. Custom accounts begin as unclassified; the report does not silently guess whether a custom asset is an investment or operating asset.

## Calculation and reconciliation

For each posted journal containing at least one cash-classified account, the report aggregates the net credit-minus-debit movement of its non-cash counterpart accounts by their configured activity. Journals with no cash-classified line (for example, a non-cash depreciation adjustment) are excluded from cash-flow activities.

Opening cash is the posted balance of cash-classified accounts before the report period. Period cash movement is the posted debit-minus-credit movement in those accounts during the period. Closing cash is opening cash plus that movement.

The report exposes unclassified movements and verifies that operating + investing + financing + unclassified movements reconcile to the posted change in cash. A report can reconcile while still showing unclassified movements; classification completeness is reported separately.

## Permissions and audit

Only workspace admins and accountants can change account classifications. Every change creates a workspace_audit_events record. Reading the report requires the workspace's admin, manager or accountant role. RPCs are security-definer functions with explicit workspace-role checks and a restricted search path.

## Scope

This is an internal bookkeeping report, not a bank-confirmed cash balance or a statutory cash-flow filing. Only transactions represented by posted journal entries are included. External bank feeds and provider submissions are outside this report.
