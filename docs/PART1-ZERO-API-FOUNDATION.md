# Part 1 — Zero-API Foundation & Accounting Safety

Status: implementation branch; review and CI required. No production migration, deployment, or merge performed.

## Money and rounding

- `src/global/money/currency-precision.js` remains the currency precision allow-list and safe-integer minor-unit guard.
- `src/global/money/rounding-policy.js` uses BigInt-backed half-up division, per-line tax rounding, and a signed invoice reconciliation amount.
- The Main Workspace invoice journal migration adds `round_off_value` and posts non-zero round-off to a dedicated `4190 Invoice Round-Off` account. Positive values credit the account; negative values debit it. Existing invoices default to zero.
- Existing SQL numeric amounts remain exact decimal values; JavaScript binary floats are not introduced as authoritative ledger amounts.

## Accounting integrity

- Main Workspace already has deferred posted-journal debit/credit equality, posted-entry and line immutability, reversal RPCs, and month-close period guards.
- Global workspace journals already have integer minor-unit lines, deferred balance checks, and immutable posted entries.
- The new Global migration adds serialized month locks, close/reopen RPCs restricted to workspace owners/admins, immutable close/reopen audit events, and reversal metadata/workflow. Reversal journals are posted through the existing double-entry posting RPC with debit/credit lines swapped.
- Period close is only allowed for completed calendar months. Reopening requires an explicit reason. Closed periods reject new journal postings.

## Local business/tax ID checks

- GSTIN strict local validation checks the existing 15-character parser, recognized PAN entity character, state code, and base-36 check digit.
- ABN validation applies the weighted Modulus-89 checksum.
- Basic offline format validators support IN, US (EIN), GB (VAT), AE (TRN), CA (BN/program account), AU (ABN), and SG (UEN).
- These checks do not verify registration existence, ownership, active status, tax eligibility, or legal identity.

## India GST rule engine

- `src/global/tax/india-gst-rule-engine.js` is a pure local evaluator for an exactly 88-entry versioned rule pack. It validates rule IDs, effective dates, official CBIC/GST source URLs, treatment, integer rate units, priorities, and declarative context predicates.
- Missing, incomplete, ambiguous, or stale rules fail closed; no external API or guessed tax rate is used.
- **Important:** the repository research specification `docs/GLOBAL-TAX-ENGINE-SPEC.md` does not contain an authoritative list of 88 India GST rules. Therefore this PR does not fabricate 88 legal rules or pretend the catalogue is populated. A source-backed 88-rule pack remains a required data/research deliverable before India automatic tax decisions can use this evaluator.

## Verification and release boundary

- Focused Node tests are in `src/global/tests/` and are included by `npm run test:global`.
- CI, CodeQL, disposable migration replay, and Cloudflare PR preview must pass before this work is considered verified.
- This branch is not merged or deployed. The existing India invoice/GSTR-1 flow is not silently rerouted through the new evaluator.
