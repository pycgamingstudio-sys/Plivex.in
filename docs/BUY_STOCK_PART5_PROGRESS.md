# Buy & Stock — Part 5: Warehouse & Logistics

**Branch:** `feat/buy-stock-part5-warehouse-logistics`  
**Base:** `feat/buy-stock-part4-serial-batch-quality`

## Scope and reuse

Part 5 completes the missing warehouse-floor location workflow without duplicating capabilities already present in Parts 2–4:
- Reuses existing multi-warehouse records, purchase receipts/GRNs and inter-warehouse stock transfers.
- Reuses the existing workspace-scoped stock reservation, release and fulfilment ledger.
- Adds warehouse bin/location registers with receiving, storage, dispatch and quarantine bin types.
- Adds quantity-controlled putaway from unallocated on-hand stock into a bin.
- Adds same-warehouse bin-to-bin transfers.
- Adds outbound dispatch directly from a bin; the bin balance and existing stock movement ledger update in one database transaction.
- Reserved dispatch must match the reservation's stock, warehouse and source document; unreserved dispatch cannot consume quantities reserved for other documents.
- Adds an append-only bin movement history and a workspace-scoped logistics screen.

## Security and consistency

- All writes use authenticated SECURITY DEFINER RPCs deriving the actor from `auth.uid()` and checking the Main Workspace role.
- Warehouse, stock and bin relationships use workspace-composite foreign keys.
- Bin balances cannot exceed unallocated on-hand stock at putaway.
- Bin transfers require active bins in the same warehouse and sufficient source-bin quantity.
- Dispatch excludes quarantined bins and checks the reservation/available-stock boundary server-side.
- Bin tables and event history are not directly readable or writable by browser roles; the UI uses the scoped read RPC.
- Idempotency keys protect putaway, bin transfer and dispatch retries.
- Bin movement history is immutable.

## Verification

- Added `scripts/part5-warehouse-logistics-migration-test.sql` for disposable PostgreSQL 16 replay.
- CI adds a separate `part5-warehouse-logistics-migration` job; it does not connect to or mutate production Supabase.
- No live database, production stock, deployed Edge Function or secrets are changed by this PR.
