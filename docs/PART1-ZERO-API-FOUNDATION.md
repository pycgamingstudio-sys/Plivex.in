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

## India GST rule engine and existing database catalogue

- The production `global.tax_rule_versions` table was read-only audited on 2026-12-15: it contains **88 verified records across seven countries**, not 88 India-only rules.
- Country distribution: US 53, CA 18, IN 8, GB 3, AE 2, AU 2, SG 2. All 88 are currently marked `verified`; no draft rows were present in this audit.
- The existing `save-invoice` flow already resolves these database records. India invoice slabs are matched to explicit tax codes (for example `GST_5`, `GST_18`, `GST_IGST_18`); non-India invoices resolve by country, jurisdiction, treatment and invoice date. Canada provincial components are resolved as a set.
- The 8 India records are rate/split baselines, not 88 HSN/SAC-specific legal classifications. The separate local evaluator in `india-gst-rule-engine.js` validates a supplied declarative India rule set, but is **not wired to the database resolver** and must not claim that the 88 cross-country records are its India pack.
- The 88 database rows are versioned records, not 88 independent statutes. `verified` means they were published with an owner reviewer attestation; it is not live government registration verification or independent legal sign-off.
- Important coverage gaps from the audit: all 53 US records cite the Tax Administrators directory and are state-level baselines, not county/city/local combined rates; Canada provincial rows currently cite the general CRA rate page rather than each province's own primary source. US invoice calculation remains in the manual path. India records do not encode HSN/SAC-specific product applicability.
- The local evaluator validates structure and fails closed on missing/ambiguous rules. It no longer assumes that an India pack must contain exactly 88 entries. No new legal tax rates or product classifications were fabricated.

## Verification and release boundary

- Focused Node tests are in `src/global/tests/` and are included by `npm run test:global`.
- CI, CodeQL, disposable migration replay, and Cloudflare PR preview must pass before this work is considered verified.
- This branch is not merged or deployed. The existing India invoice/GSTR-1 flow is not silently rerouted through the new evaluator.
