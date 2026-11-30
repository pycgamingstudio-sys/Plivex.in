# Plivex — Master Delivery Tracker (Non-AI)

**Scope:** 52 non-AI workstreams in Part 4. Nova/AI excluded. **Workspace:** Main Workspace only. **Countries:** India, USA, UK, UAE, Canada, Australia and Singapore. **Date:** 30 November 2026.

No item is marked Production verified: the consolidated PR is unmerged and production acceptance evidence is incomplete. Statuses follow Pending → In progress → Implemented → Automated tests passed → Production verified.

| # | Workstream | Status | Evidence / remaining acceptance |
|---:|---|---|---|
| 1 | Feature inventory and baseline | In progress | Repository routes, Supabase catalog and migration ledger inventoried; exhaustive route/feature-flag/provider-ID map and owner mapping remain. |
| 2 | Competitive workflow gap matrix | In progress | Blueprint gap-closure register exists; full requirement-to-implementation/owner/migration/test matrix remains. |
| 3 | Main Workspace end-to-end | In progress | Single-workspace architecture and country context exist; complete role-based E2E matrix across all seven countries remains. |
| 4 | Desktop and mobile navigation | Automated tests passed | Navigation and mobile layout regression tests passed in candidate CI; production browser smoke evidence remains. |
| 5 | Industry workflows | In progress | Retail, wholesale, services and manufacturing foundations exist; complete scenario acceptance remains. |
| 6 | Document management | Implemented | Private storage, version metadata, retention and legal-hold controls exist in candidate; malware scan and production lifecycle evidence remain. |
| 7 | Sales documents | In progress | Invoice, quotation, order, challan and note foundations exist; complete lifecycle-to-ledger acceptance remains. |
| 8 | CRM and lead management | In progress | CRM pipeline, ownership, activities, conversion and reminders exist; all-source dedupe and external lead adapter acceptance remain. |
| 9 | Customer and supplier records | Implemented | Customer/supplier records, onboarding and portal boundaries exist; complete merge and production lifecycle evidence remain. |
| 10 | Onboarding and discovery | In progress | Country/entity/currency/tax onboarding foundations exist; seven-country end-to-end acceptance remains. |
| 11 | Tax rules registry | In progress | Versioned tax registry and baseline rule set exist; legal approval/promotion governance and full effective-date matrix remain. |
| 12 | Seven-country localization | In progress | Seven-country identity/currency foundations exist; full localized UI, document and regression matrix remains. |
| 13 | GST and TDS | In progress | GST/TDS preparation foundations exist; complete thresholds, reports, reconciliations and statutory review remain. |
| 14 | GSTR-1 preparation | In progress | Draft preparation/export foundations and tests exist; complete source reconciliation and export acceptance remain. |
| 15 | GSTR-2B and ITC reconciliation | In progress | CSV import, matching and discrepancy review foundations exist; full statutory ITC rules and production evidence remain. |
| 16 | GSTR-3B and calendar | In progress | Worksheet and due-date calendar foundations exist; statutory cross-head utilization and QRMP acceptance remain. |
| 17 | E-invoice and e-way bill | Pending | Internal preparation only; authorized IRP/GSTN adapter, sandbox and acknowledgement lifecycle are prerequisites. |
| 18 | Double-entry accounting | Automated tests passed | Journal balance and immutability integration suites passed on candidate; production posting/reconciliation acceptance remains. |
| 19 | Chart of accounts and ledger | Automated tests passed | Ledger/reporting schema and accounting regression suites passed on candidate; production reconciliation remains. |
| 20 | Bank reconciliation | In progress | CSV import, matching, review and period guards exist; full provider feeds and end-to-end evidence remain. |
| 21 | Financial statements | In progress | P&L, balance-sheet and cash-flow foundations exist; independent source-to-statement reconciliation remains. |
| 22 | Cash flow and ageing | In progress | Cash-flow and AR/AP ageing foundations exist; as-of and full classification reconciliation remains. |
| 23 | Payments and allocations | Automated tests passed | Partial allocation, refund and idempotency regression suites passed on candidate; live provider lifecycle remains external. |
| 24 | Invoice and quotation tax | In progress | Tax calculation/snapshot foundations exist; complete seven-country acceptance matrix remains. |
| 25 | Multi-warehouse | Automated tests passed | Warehouse and location-scope regression suites passed on candidate; production transfer reconciliation remains. |
| 26 | Batch and serial tracking | In progress | Batch/serial traceability foundations exist; full inward-to-outward production trace remains. |
| 27 | Stock transfers | Automated tests passed | Transfer/in-transit and atomicity suites passed on candidate; production workflow evidence remains. |
| 28 | PO and GRN | Automated tests passed | Procurement, receipt and three-way matching suites passed on candidate; production workflow evidence remains. |
| 29 | Supplier portal | Implemented | Token-scoped supplier onboarding and server-side validation exist; external email/provider and production portal tests remain. |
| 30 | Sales fulfilment | In progress | Reservation, dispatch and backorder foundations exist; full partial-fulfilment/returns reconciliation remains. |
| 31 | Roles and permissions | Automated tests passed | RBAC, permission and branch-scope tests passed on candidate; complete action/resource/role matrix and production audit remain. |
| 32 | Branches and entities | In progress | Entity/branch context and scope guards exist; full cross-entity reporting and production isolation matrix remain. |
| 33 | Approval workflows | Automated tests passed | Approval, stale-state, expiry and delegation suites passed on candidate; all context-based approval rules remain. |
| 34 | Delegation | Automated tests passed | Time-bound delegation and revocation foundations have passing candidate tests; full role/scope matrix remains. |
| 35 | Audit and export | Implemented | Append-only audit and controlled-export foundations exist; complete export authorization and production evidence remain. |
| 36 | Automation engine | In progress | Scheduled follow-ups, retries and execution history exist; complete safe trigger/action catalogue and approval-gated writes remain. |
| 37 | API and webhooks | Automated tests passed | API scope, idempotency, signature and replay-protection contract tests passed on candidate; provider-specific sandbox evidence remains. |
| 38 | MCP/integration access boundary | In progress | Scoped read access and revocation foundations exist; full write-scope review and connector acceptance remain. |
| 39 | Entitlement registry | Automated tests passed | Server-side entitlement and grace-period regression tests passed on candidate; full customer/provider reconciliation remains. |
| 40 | Free plan mapping | Implemented | Existing plan/feature foundations retained; customer cohort and production entitlement reconciliation remains. |
| 41 | Basic plan mapping | Implemented | Existing plan/feature foundations retained; provider and customer cohort reconciliation remains. |
| 42 | Pro plan mapping | Implemented | Existing plan/feature foundations retained; provider and customer cohort reconciliation remains. |
| 43 | Enterprise plan mapping | Implemented | Enterprise entitlement/governance foundations exist; real-world usage and provider verification remain. |
| 44 | Grandfathering | In progress | Legacy entitlement/grace-period guards exist; customer-by-customer contract reconciliation remains. |
| 45 | Commercial engine | Implemented | Existing Paddle/Cashfree provider code and identifiers are preserved; sandbox purchases and seven-country price verification deferred until website readiness. |
| 46 | FX and multi-currency | In progress | Dated FX snapshots and currency-scoped posting/report foundations exist; full realized/unrealized close reconciliation remains. |
| 47 | Consolidated reporting | In progress | Entity/currency reporting foundations exist; inter-entity mapping and elimination acceptance remains. |
| 48 | Security remediation | In progress | Live advisors report Candidate migration `20261130280000_part4_service_only_rls_deny_policies.sql` adds deny-all policies and revokes API-role grants on 18 verified service-only tables; catalog regression checks caller identity, pinned search_path and workspace guard patterns for authenticated SECURITY DEFINER RPCs. Hosted leaked-password protection and live advisor recheck remain open. |
| 49 | Reliability and monitoring | In progress | Retry, idempotency, metrics and alert foundations exist; production alert thresholds, queue recovery and on-call evidence remain. |
| 50 | Backup and restore | Implemented | Backup/restore runbook and isolated restore workflow exist; successful signed restore drill is not yet evidenced. |
| 51 | Release and rollback | Implemented | Staged-release and forward-repair/rollback runbooks exist; production rollback drill and automatic disable thresholds remain. |
| 52 | Production acceptance | Pending | Requires merged release, deployed target evidence, role-based E2E, smoke tests, reviewer approval and timestamped evidence pack. |

## Evidence boundary

- Primary PR: [#260](https://github.com/pycgamingstudio-sys/Plivex.in/pull/260), branch `integration/stages-1-3-consolidated`. Part 4 baseline commit: `79b44670c12b0b699cb1ea8053773e5340c76148`.
- PR #260 is open/draft and diverged from `main`; it is not production code.
- Candidate CI passed on that head, including build, lint, typecheck, membership/global tests and disposable PostgreSQL migration replay.
- Live Supabase read-only inventory: 145 base tables, 227 functions, 166 policies, 169 migration-ledger entries; latest live migration `20261130114319`.
- No candidate migrations were applied to production. No production deployment or provider purchase is claimed.

Every status update must cite commit/PR, migration, exact test run, environment, timestamp and reviewer. Production verified requires deployed commit and smoke-test evidence from the actual target environment.
