# Buy & Stock — Part 4: Serial, Batch & Quality Controls

**Branch:** `feat/buy-stock-part4-serial-batch-quality`  
**Base:** `feat/buy-stock-part3-stock-controls`

## Delivered
- Integrates the existing serial-number traceability workflow into the Inventory & Procurement workspace; does not create a duplicate serial register.
- Adds a batch quality register over received Main Workspace inventory batches.
- Supports quarantine, recall, quality rejection and controlled release with a mandatory reason.
- Storekeepers may quarantine; only managers/admins may recall, reject or release.
- Prevents release of expired batches.
- Adds an append-only batch quality event history and workspace-composite stock/warehouse constraints.
- Uses authenticated, role-checked RPCs; browser clients do not access service-only batch control/event tables.

## Verification boundary
- Static SQL/UI contract tests are added and CI is required.
- The migration has not been executed against a local or live Supabase database in this environment.
- No production database, inventory records, deployed Edge Function or secrets were changed.
