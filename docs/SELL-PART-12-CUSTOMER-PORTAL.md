# Sell Part 12 — Customer-Facing Sales Portal

Status: implementation in review; not production-ready until CI and release checks pass.

## Reused existing capabilities

- Verified customer identities mapped by workspace administrators to exact client records.
- Revocable customer access grants and customer/workspace-scoped document listing.
- Issued invoice and sent quotation visibility; quotations can be accepted or declined.
- Contract visibility tied to shared sales source documents and the verified signer identity.
- Customer support tickets and threaded communication.
- Existing secure, expiring, revocable public invoice/quotation links remain separate from authenticated portal access.

## Part 12 changes

- Customer decisions can now include an optional note (maximum 2,000 characters). The existing authenticated quotation-response RPC stores the note in the append-only customer portal event record; no client-side status mutation was added.
- Invoice listing now shows the outstanding amount, calculated from the stored total and paid amounts in integer minor units. It clamps negative outstanding values to zero and does not invent a payment status or initiate collection.

## Security boundaries

- Portal reads continue through the existing verified identity and active access-grant checks.
- Quotation decisions continue through the existing workspace/client-scoped server RPC with row locking and audit events.
- No bearer tokens or share secrets are exposed in the portal.
- Revoked grants remain denied by the existing server-side access checks.
- Customer messages are length-limited in the UI and validated by the RPC.

## Explicit non-goals

- No payment collection, payment-provider checkout, or refund initiation.
- No changes to the Tax Engine, invoice tax calculations, or tax migrations.
- No replacement of CRM, accounting, inventory, contracts, or support systems.
- No claim of production deployment.

## Verification

- Existing verified-customer portal tests remain in place.
- Added UI regression tests for quotation decision notes and outstanding balances.
- Build, global test suite, migration validation, and browser tests must pass on the final PR head before this part can be marked complete.
