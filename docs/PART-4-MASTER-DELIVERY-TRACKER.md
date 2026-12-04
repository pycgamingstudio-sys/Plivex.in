# Plivex — Master Delivery Tracker (Non-AI)

**Scope:** 52 non-AI workstreams in Part 4. Nova/AI excluded. **Workspace:** Main Workspace only. **Countries:** India, USA, UK, UAE, Canada, Australia and Singapore. **Updated:** 4 December 2026.

No item is marked Production verified: the consolidated PR is unmerged and production acceptance evidence is incomplete. Statuses follow Pending → In progress → Implemented → Automated tests passed → Production verified.

| # | Workstream | Status | Evidence / remaining acceptance |
|---:|---|---|---|
| 1 | Feature inventory and baseline | Automated tests passed | The baseline tests verify deterministic output, route owners and gates, Edge Function entrypoints, candidate migration files and Paddle setting names. Hosted provider IDs require a provider-side inventory. |
| 2 | Competitive workflow gap matrix | Automated tests passed | The [requirement crosswalk](PART-4-REQUIREMENT-CROSSWALK.md) maps all 52 workstreams. Governance tests reject missing and duplicate entries and invalid evidence paths. |
| 3 | Main Workspace end-to-end | In progress | Single-workspace architecture and country context exist; complete role-based E2E matrix across all seven countries remains. |
| 4 | Desktop and mobile navigation | Automated tests passed | Navigation and mobile layout regression tests passed in candidate CI; production browser smoke evidence remains. |
| 5 | Industry workflows | In progress | Retail, wholesale, services and manufacturing foundations exist; complete scenario acceptance remains. |
| 6 | Document management | Automated tests passed | Disposable PostgreSQL tests cover private document roles, version lineage, retention, legal holds and archived-object retry. Malware scanning and hosted lifecycle checks remain open. |
| 7 | Sales documents | Automated tests passed | Disposable PostgreSQL follows the same quotation through acceptance, conversion, VAT invoice issuance and payment. It reconciles balanced journals and verifies repeat submissions create one invoice and payment. Production evidence remains pending. |
| 8 | CRM and lead management | In progress | The lead form reviews normalized email and phone matches across workspace lead sources and preserves owner and currency on edit. Automated ingest deduplication and connector acceptance remain. |
| 9 | Customer and supplier records | Automated tests passed | Disposable PostgreSQL tests cover verified customer grants, workspace scoping, revocation and supplier profile submission. Customer merge and production lifecycle evidence remain. |
| 10 | Onboarding and discovery | Automated tests passed | Chromium drives the Main Workspace onboarding form for all seven countries with a synthetic authenticated provider, verifying currency review and the submitted country, locale and work profile. Live identity-provider acceptance remains pending. |
| 11 | Tax rules registry | In progress | Live Supabase on 4 December 2026 reports 88 baseline rules in verified status across all seven countries, each with a recorded reviewer. Effective-date, jurisdiction and end-to-end issuance tests remain. |
| 12 | Seven-country localization | Automated tests passed | Seven-country browser tests cover country, currency and locale choices. Invoice sharing recognizes all seven national phone formats and invoice preview and historical downloads prefer the saved locale. Local-language coverage for every screen remains outside this test. |
| 13 | GST and TDS | In progress | PR #260 includes a quarter review export and date-specific TDS forms for the 2026 Act transition. Threshold automation, final Protean validation and statutory review remain. |
| 14 | GSTR-1 preparation | In progress | PR #260 exports an accountant review CSV and the Plivex draft JSON. A GST Portal upload format and official utility acceptance remain. |
| 15 | GSTR-2B and ITC reconciliation | In progress | CSV and regular B2B portal JSON import preserve ITC review. The disposable PostgreSQL suite covers recipient GSTIN, prior-period invoices and duplicate imports. Other portal sections and statutory ITC acceptance remain. |
| 16 | GSTR-3B and calendar | Automated tests passed | The ordinary outward-tax ITC preview and QRMP calendar have automated coverage for allocation order, both state groups, optional IFF, PMT-06, leap years and quarter rollover. GST Portal extensions and special balances still require review. |
| 17 | E-invoice and e-way bill | In progress | Internal preparation and an IRIS sandbox operator runner exist. Provider credentials, live sandbox acknowledgement, authorized production submission and lifecycle acceptance remain. |
| 18 | Double-entry accounting | Automated tests passed | Journal balance and immutability integration suites passed on candidate; production posting/reconciliation acceptance remains. |
| 19 | Chart of accounts and ledger | Automated tests passed | Ledger/reporting schema and accounting regression suites passed on candidate; production reconciliation remains. |
| 20 | Bank reconciliation | In progress | CSV and supported selectable-text PDFs use review-first reconciliation. PDFs retain private source evidence and must balance before import. Scanned or encrypted statements can use the bank CSV export. Authenticated provider verification and live feeds remain. |
| 21 | Financial statements | Automated tests passed | Disposable PostgreSQL reconciles posted journals to trial balance, general ledger, P&L, balance sheet and cash flow. It covers draft exclusion, non-cash entries and cross-workspace denial. Reconciliation with production source records remains. |
| 22 | Cash flow and ageing | Automated tests passed | Disposable PostgreSQL reconciles forecast and ageing balances, including mismatched payment snapshots, void notes, supplier credits without bills and cross-workspace access. Production source reconciliation remains. |
| 23 | Payments and allocations | Automated tests passed | Partial allocation, refund and idempotency regression suites passed on candidate; live provider lifecycle remains external. |
| 24 | Invoice and quotation tax | In progress | Tax calculation/snapshot foundations exist; complete seven-country acceptance matrix remains. |
| 25 | Multi-warehouse | Automated tests passed | Warehouse and location-scope regression suites passed on candidate; production transfer reconciliation remains. |
| 26 | Batch and serial tracking | In progress | Bulk serial registration validates the complete receipt before writing and binds retries to its original stock, warehouse and serial set. The serial lifecycle fixture exercises transfer, issued-invoice sale and return linkage. Candidate CI and production evidence remain pending. |
| 27 | Stock transfers | Automated tests passed | Transfer/in-transit and atomicity suites passed on candidate; production workflow evidence remains. |
| 28 | PO and GRN | Automated tests passed | Procurement, receipt and three-way matching suites passed on candidate; production workflow evidence remains. |
| 29 | Supplier portal | Automated tests passed | Management rejects inactive members and membership lookup failures. Passing disposable PostgreSQL checks cover token expiry, revocation, one-time use and its audit event. External email and hosted portal smoke tests remain. |
| 30 | Sales fulfilment | In progress | Disposable candidate SQL checks quantity reservations, release on cancellation and dispatch. Full partial-fulfilment, returns and ledger reconciliation remain. |
| 31 | Roles and permissions | Automated tests passed | RBAC, permission and branch-scope tests passed on candidate; complete action/resource/role matrix and production audit remain. |
| 32 | Branches and entities | In progress | Entity/branch context and scope guards exist; full cross-entity reporting and production isolation matrix remain. |
| 33 | Approval workflows | Automated tests passed | Approval, stale-state, expiry and delegation suites passed on candidate; all context-based approval rules remain. |
| 34 | Delegation | Automated tests passed | Time-bound delegation and revocation foundations have passing candidate tests; full role/scope matrix remains. |
| 35 | Audit and export | Automated tests passed | Disposable PostgreSQL tests cover manager export scope, authorization after permission revocation, immutable audit and controlled retention. Hosted export download and retention evidence remain. |
| 36 | Automation engine | In progress | Scheduled follow-ups, retries and execution history exist; complete safe trigger/action catalogue and approval-gated writes remain. |
| 37 | API and webhooks | Automated tests passed | API scope, idempotency, signature and replay-protection contract tests passed on candidate; provider-specific sandbox evidence remains. |
| 38 | MCP/integration access boundary | In progress | Scoped read access and revocation foundations exist; full write-scope review and connector acceptance remain. |
| 39 | Entitlement registry | Automated tests passed | Server-side entitlement and grace-period regression tests passed on candidate; full customer/provider reconciliation remains. |
| 40 | Free plan mapping | Automated tests passed | Disposable PostgreSQL compares the versioned Free feature map against the existing server feature catalogue. Production account reconciliation remains. |
| 41 | Basic plan mapping | Automated tests passed | Disposable PostgreSQL compares the versioned Basic feature map with the existing server catalogue and exercises lead access through the subscription lifecycle. Hosted provider and cohort reconciliation remain. |
| 42 | Pro plan mapping | Automated tests passed | Disposable PostgreSQL compares the versioned Pro feature map with the existing server catalogue and verifies an active Pro team entitlement. Hosted provider and cohort reconciliation remain. |
| 43 | Enterprise plan mapping | Implemented | The Enterprise contract fixture validates versioned entitlements. The historical enterprise_yearly checkout ID selects India Pro Yearly. A reviewed standalone Enterprise catalogue and actual provider or contract mapping are still needed. |
| 44 | Grandfathering | In progress | Disposable PostgreSQL exercises historical plan versions, override precedence and expiry. Customer-by-customer reconciliation still requires reviewed contract records. |
| 45 | Commercial engine | Automated tests passed | All seven country price and checkout-currency configurations pass Node tests. Disposable PostgreSQL exercises Paddle activation, grace, pause, resume and refund. Real Paddle and Cashfree sandbox purchases remain. |
| 46 | FX and multi-currency | In progress | Dated FX snapshots and currency-scoped posting/report foundations exist; full realized/unrealized close reconciliation remains. |
| 47 | Consolidated reporting | In progress | Entity/currency reporting foundations exist; inter-entity mapping and elimination acceptance remains. |
| 48 | Security remediation | In progress | Candidate migration `20261130280000_part4_service_only_rls_deny_policies.sql` adds deny-all policies and revokes API-role grants on 18 verified service-only tables; catalog regression checks caller identity, pinned search_path and workspace guard patterns for authenticated SECURITY DEFINER RPCs. Hosted leaked-password protection and live advisor recheck remain open. |
| 49 | Reliability and monitoring | In progress | Retry, idempotency, metrics and alert foundations exist; production alert thresholds, queue recovery and on-call evidence remain. |
| 50 | Backup and restore | Automated tests passed | CI runs a disposable PostgreSQL dump and restore and compares restored policy counts and India payment-log integrity. A signed hosted restore drill remains open. |
| 51 | Release and rollback | Automated tests passed | CI executes migration rollback probes and verifies the failed changes leave no schema residue. The production rollback drill and automatic disable thresholds remain open. |
| 52 | Production acceptance | Pending | Requires merged release, deployed target evidence, role-based E2E, smoke tests, reviewer approval and timestamped evidence pack. |

## Evidence boundary

- Primary PR: [#260](https://github.com/pycgamingstudio-sys/Plivex.in/pull/260), branch `integration/stages-1-3-consolidated`. Part 4 baseline commit: `79b44670c12b0b699cb1ea8053773e5340c76148`.
- PR #260 is open and draft. Apply the acceptance rules to the current PR head and its exact checks.
- India preparation baseline `9088f6a2`: [Global Foundation CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47296419773) passed the GSTR-2B portal import and ITC integration test in disposable PostgreSQL on 4 December 2026. Provider setup and external validation steps are in [India compliance provider setup](india-compliance-provider-setup.md).
- Candidate `5d1d9a43` passed disposable database replay and the portal, plan entitlement, document and governance regressions in [Global Foundation CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47356267215) on 4 December 2026. The run includes the isolated restore and rollback probes. Codex reviewed the automated results for PR #260.
- Candidate `50badd15` passed the posted-journal, financial statement and direct cash-flow regressions in [Global Foundation CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47356857217) on 4 December 2026 using disposable PostgreSQL. Codex reviewed the automated results for PR #260.
- Candidate `40f579b4` passed repository inventory and commercial regression tests, the historical checkout mapping, and disposable PostgreSQL verification for receivable and payable ageing, CRM contact matching and sales-document reservations on 4 December 2026. Codex reviewed the results in [Global Foundation CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47359618871) and [delivery governance](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47359618936) for PR #260.
- The initial live Supabase inventory was a 30 November 2026 snapshot. Refresh the live migration and advisor inventory during release verification.
- Nova acceptance is tracked in the [21-item Nova ledger](PLIVEX-NOVA-FINAL-COMPLETE-21-ACCEPTANCE.md).
- No candidate migrations were applied to production. No production deployment or provider purchase is claimed.

Every status update must cite commit/PR, migration, exact test run, environment, timestamp and reviewer. Production verified requires deployed commit and smoke-test evidence from the actual target environment.
