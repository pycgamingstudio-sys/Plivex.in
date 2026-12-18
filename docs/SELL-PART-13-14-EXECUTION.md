# Sell Parts 13–14 — Execution Audit

Status: discovery complete; implementation and verification are in progress. This document is not a completion claim.

Working branch: `feat/sell-parts-13-14-returns-pricing`
Base: `feat/sell-ultimate-working-verified` at Part 12 merge commit `389f52948377fb47121ab4e606bb8574610ec4f8`.

## Part 13 — Returns, replacements and sales credit

### Existing capability reused
- `WorkspaceFulfilment.jsx` already exposes a customer-return form for delivered/closed fulfilments.
- `20261206052000_main_workspace_fulfilment_returns.sql` provides `sales_fulfilment_returns` and the authenticated `main_workspace_record_fulfilment_return` RPC.
- The RPC requires an issued credit note linked to the invoice/fulfilment, validates delivered quantities and source invoice revenue/tax ceilings, posts the journal and customer-return inventory movements in one transaction, uses an idempotency key/fingerprint, and writes an audit event.
- The fulfilment listing exposes returned quantities.

### Gaps to close
- No first-class return line/history record suitable for per-item inspection.
- No inspection outcome or disposition workflow (saleable, quarantine, write-off) with stock-safe accounting.
- No linked replacement-order workflow that prevents duplicate replacements and preserves the source return/customer.
- The existing return RPC posts returned stock directly; inspection must be designed without silently double-counting or changing the existing inventory ledger semantics.
- Tests currently cover fulfilment lifecycle generally, but do not provide end-to-end customer return, inspection, or replacement coverage.

## Part 14 — Pricing intelligence and price lists

### Existing capability reused
- Main Workspace sales orders and their item snapshots are persisted by existing sales-document RPCs.
- The stock catalogue remains the canonical product/stock source.
- Services currently have reusable rates in the existing catalogue UI.
- The in-app subscription paywall is a separate billing surface and must not be changed.

### Gaps to close
- No sales-specific customer price-list tables or management workflow were found in the Part 12 integration tree.
- No server-side price resolution for customer, product, quantity tier, validity window, or currency was found.
- No persisted discount/bundle rules, approval thresholds, or margin-visibility permission path was found.
- Existing sales-order item prices are supplied by the caller; adding a client-side-only price list would not provide authoritative price validation or immutable pricing evidence.

## Implementation boundaries
- Extend the existing Main Workspace Sell, stock, fulfilment, accounting and customer records; do not create parallel inventory or customer systems.
- Preserve current return RPC behavior and all existing sales-document contracts unless a forward-compatible migration is proven.
- Price-list rules must not modify tax rates, tax calculations, tax snapshots, or Tax Engine migrations. Prices/discounts are pre-tax commercial inputs only.
- Never auto-issue credit notes, create replacement orders, dispatch stock, or silently override an approved price.
- Keep all reads/writes workspace-scoped, server-validated, permission-gated, idempotent where mutating, and auditable.
- Production migration application and deployment are separate release steps; CI/preview success is not production deployment.

## Acceptance gates
- Part 13: per-line return evidence; inspection decisions; safe stock disposition; replacement order linked to one return and original customer; credit-note ceiling; replay/duplicate/race tests; cross-workspace denial; browser workflows.
- Part 14: customer/product price lists; date/currency constraints; volume tiers; discount and bundle validation; server-side resolution; margin permission checks; immutable order/quotation price snapshots; duplicate/race and cross-workspace tests; browser workflows.
- Both parts: migration replay, RLS tests, focused Node tests, lint, typecheck, standard/unified builds, browser smoke tests, and full CI on the final PR head.
