# Buy & Stock — Part 2: Procurement & Purchase

**Branch:** `feat/buy-stock-part2-procurement`  
**Base:** `main`  
**Scope:** Main Workspace procurement workflow enhancement.

## Delivered in this part

1. **Approved supplier directory for purchasing**
   - Added the `purchase.directory` action to `workspace-supplier-portal`.
   - The action uses the existing authenticated workspace context and manager/admin guard.
   - It returns only approved suppliers, scoped to the current workspace, with the minimum fields required by the PO composer.
   - The PO composer no longer asks the user to type an unverified supplier name.

2. **Multi-line purchase order and goods receipt**
   - Replaced the single-product PO form with repeatable product lines.
   - Each PO line captures product, quantity and unit cost; the composer shows line totals and a live order total.
   - Supports up to 200 PO lines at the database boundary.
   - Captures supplier reference, expected delivery and internal notes.
   - The order register now shows line count and calculated order value.
   - Upgraded Goods Received from one PO line per receipt to a multi-line GRN against one PO and receiving warehouse.
   - Each receipt line supports partial quantities, batch/lot and expiry details; duplicate line selection is prevented in the UI and over-receipt remains server-guarded.

3. **Supplier identity and idempotent PO RPC**
   - Added nullable `supplier_id`, `idempotency_key` and `request_fingerprint` columns to Main Workspace `public.purchase_orders`.
   - Added a workspace-composite foreign key to the existing Main Workspace `public.suppliers` table.
   - New seven-argument RPC validates the supplier is approved in the caller's workspace, validates all stock lines, and writes the PO and all lines in one database transaction.
   - An advisory transaction lock plus unique workspace/idempotency index makes retries safe and binds each key to the original request fingerprint.
   - Existing five-argument RPC signature remains intact for older callers; no existing PO rows are rewritten.

4. **Regression contract**
   - Added `supabase/tests/main-workspace-procurement-supplier-po.integration.sql` to verify the new schema, composite supplier relationship, scoped idempotency index, function security and compatibility signature.

## Safety and compatibility

- All new purchasing UI reads suppliers through the existing server-side supplier portal Edge Function; the browser does not query the service-only supplier table directly.
- The Edge Function returns only approved suppliers for the authenticated Main Workspace.
- The new PO RPC uses `auth.uid()` and `has_ws_role`; it does not accept a client-supplied user or workspace identity.
- The supplier foreign key prevents cross-workspace supplier references.
- Existing supplier name snapshot remains for legacy display and historical records.
- Existing goods receipt RPC and data model are unchanged.
- Existing five-argument PO RPC remains available for backward compatibility.
- No production data, live database, deployed Edge Function, or secrets were changed.

## Verification boundary

Repository changes and SQL contract assertions are committed. The SQL integration test has not been executed against a live or local Supabase database in this environment. CI must run before the PR can be considered verified or merged. No production deployment is claimed.

## Follow-up work

The next phases should extend PO approval/revision lifecycle, multi-line receipt UI, supplier bill/PO/receipt three-way matching, procurement analytics, and the existing purchase return/credit-note workflow. Avoid duplicating existing global-schema purchasing features; any reuse must first be proven compatible with Main Workspace workspace IDs and RLS boundaries.
