# People & Work — Approvals

## Shared workspace surface

The Approvals page is available at `/workspace/approvals` and is linked from the workspace navigation. It uses the existing `workspace-approvals` Edge Function; it does not create a second approval store.

The page provides:
- The latest 200 workspace approval requests, separated into pending and completed items.
- Sequential level and parallel-group status from the shared approval tables.
- Approve/reject decisions with an optional note capped at 1,000 characters.
- Policy listing and policy creation for the existing allowlisted business action types.
- Temporary permission delegation to active workspace members, with permission-key selection, expiry capped by the existing 90-day server rule, and early revocation.
- Up to five sequential role levels, minimum amount/currency, expiry and escalation settings.

## Security boundary

The page does not treat client-side role checks as authorization. Every read, policy write and decision is submitted to the Edge Function, which resolves the authenticated user and active Main Workspace membership and checks the relevant server-side permission. Approval decisions are finalized by the existing database RPC, which enforces active approver role and self-approval restrictions and writes the decision audit event.

The queue intentionally displays only the safe request summary and step metadata returned by the Edge Function; it does not render the raw immutable approval snapshot.

Payroll finalization already uses the shared approval request contract through the existing payroll command and is visible in this queue. This page does not directly finalize payroll, post journals, publish payslips, or execute the underlying business operation after a decision.

## Boundaries

- This delivery adds the shared approvals user interface and navigation over the existing approval engine. It does not claim new approval gates for every HR lifecycle command or project/task mutation.
- Existing HR leave decisions remain on their current server-authorized HR command path; moving them into shared approval policies requires a separate transactional integration and is not implied by this page.
- Existing purchasing, stock, invoice, expense, bank and journal approval behavior remains governed by their current server-side command paths.
- No production deployment, live approval decision, production policy change, or production data mutation is included.
