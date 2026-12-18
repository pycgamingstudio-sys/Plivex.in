# Buy & Stock — Part 7: Final Integration & Operational Acceptance

**Branch:** `feat/buy-stock-part7-final-integration`  
**Base:** `feat/buy-stock-part6-intelligence-automation`

## Purpose

Final acceptance and integration hardening for the existing Buy & Stock capabilities. This part does not create a second inventory, purchasing, warehouse or analytics module.

## Delivered

- Adds a cross-part acceptance suite covering the single Inventory & Procurement workspace and its eight connected sections.
- Verifies shared workspace scoping and bounded parent data reads.
- Verifies approved-supplier procurement, idempotent purchase-order creation, goods receipt and stock transfer RPC wiring.
- Verifies cycle-count approval and stale-snapshot protection.
- Verifies serial traceability, batch quality permissions, expiry restrictions and immutable quality history.
- Verifies bin operations, reservation-aware dispatch and immutable warehouse movement history.
- Verifies that intelligence suggestions only prefill a purchase-order draft and cannot submit purchases automatically.
- Reuses the existing UI, database tables, migrations, RPCs and ledgers from Parts 1–6.

## Boundaries

- No new production tables, migration, Edge Function, secret, external service or automatic purchasing process is introduced.
- No live Supabase data, stock balance, purchase order, supplier record or production deployment is changed.
- This acceptance suite is a repository contract test; it does not replace disposable PostgreSQL migration replay or real authenticated end-to-end testing.
- Earlier Parts 2–6 remain stacked in their existing PR chain and are not merged by this part.

## Verification required

- Run `npm run test:global`, lint, typecheck and both standard/unified builds.
- Run all stacked Part 4, Part 5 and owner-controls migration CI jobs.
- Run the public and mocked authenticated browser smoke suite.
- Re-check that the successful CI run belongs to this branch's exact head commit before declaring Part 7 CI-verified.
