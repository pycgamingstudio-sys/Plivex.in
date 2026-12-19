# Plivex Customer Ultimate — Progress Log

## Mission
Complete the existing Customer tab in one isolated feature branch. Preserve working functionality; improve and connect the existing Clients, Leads, Pipeline, Forecast, Campaigns, Tickets, and Customer Portal modules. Do not merge into `main` until the entire Customer ecosystem passes its completion gates.

## Branch contract
- Repository: `pycgamingstudio-sys/Plivex.in`
- Dedicated branch: `feat/customer-ultimate`
- Base commit: `280aed3740da593efe01692c3afe6d5f27105d9e` (main at branch creation)
- One branch for all six execution parts.
- Keep implementation commits and this log on the same branch.
- No intermediate merge to `main`. A draft PR may be used for CI/preview validation while work continues; keep it draft until all seven modules and cross-module acceptance tests are complete.
- Production data and deployed functions are not changed as part of ordinary branch implementation. Production rollout requires separate migration/function verification.

## Six-part delivery map
1. Existing audit — completed as read-only inspection before branch implementation.
2. Clients — implementation complete on the feature branch; real signed-in workspace acceptance remains separate. Existing client directory, data model, lifecycle, contact/company relationships, duplicate controls, activity, invoice/quotation connections, and portal identity mapping.
3. Leads — scoring, capture, qualification, assignment, conversion, follow-up sequences, and client/deal lifecycle consistency.
4. Pipeline — configurable pipelines, stage gates, deal health, collaboration, immutable stage history, and forecast-ready data.
5. Forecast + Campaigns — evidence-based forecasts, targets/scenarios, campaign audiences/journeys, consent, attribution, experiments, and provider readiness.
6. Tickets + Customer Portal — support lifecycle, SLA, customer self-service, secure document access, and end-to-end integration.

## Research principles and benchmark findings
Research is used as a capability benchmark, not as a reason to copy competitors' UI or add ungrounded features.

- Salesforce Sales Cloud: account/contact/lead/opportunity lifecycle, approvals, advanced forecasting, pipeline inspection, team selling, revenue intelligence, and AI-assisted selling. Reference: https://www.salesforce.com/sales/cloud/guide/
- Microsoft Dynamics 365 Sales: predictive lead/opportunity scoring, relationship analytics, sales forecasting, work lists, conditional sequences, dashboards, and responsible AI controls. Reference: https://learn.microsoft.com/en-us/dynamics365/sales/
- HubSpot: unified CRM foundation connecting marketing, sales, and service; contact timeline, automation, reporting, and customer self-service concepts. Reference: https://www.hubspot.com/products/crm
- Zoho CRM: process enforcement, cadences, omnichannel interaction history, lead scoring, anomaly detection, customizable layouts, teamspaces, and extensibility. Reference: https://help.zoho.com/portal/en/kb/crm/getting-started/articles/welcome-to-zoho-crm
- Pipedrive: configurable pipelines, activity-driven selling, workflow automation, sales dashboards, forecasting, stalled-deal signals, and integrations. Reference: https://www.pipedrive.com/en/crm/features/crm-functions

### Product principles to implement where supported by Plivex architecture
1. A unified customer record and relationship graph; avoid disconnected copies of the same person/company.
2. Full customer 360: profile, contacts, activities, communications, opportunities, invoices, quotations, payments, tickets, consent, and portal access.
3. Fast daily workflows: global search, saved views, bulk actions with confirmation, keyboard-accessible actions, contextual create flows, and clear empty/loading/error states.
4. Explainable intelligence: show why a lead/deal is prioritized; distinguish actuals from estimates; never fabricate scores, enrichment, attribution, or forecast certainty.
5. Configurable processes with server-side validation and audit history.
6. Strict workspace isolation, least-privilege permissions, verified customer identity, and privacy-aware communication preferences.
7. International-ready data: country-aware identifiers, phone/email normalization, locale/currency/date formatting, and no India-only assumptions.
8. Reuse Plivex's existing design system and teal primary identity; do not introduce a competing primary palette.

## Baseline audit observations (read-only; revalidate before changing)
- Existing CRM functionality is spread across `CrmTab.jsx`, `WorkspaceCRMPanel.jsx`, shared record stores/mappers, SQL RPCs, and workspace Edge Functions.
- The Dashboard CRM and Workspace CRM surfaces have different data-access paths and need a single consistent contract.
- The client store mapper currently exposes only a narrow set of fields; any expanded data contract must be reconciled with the real production table and all callers before changing it.
- Existing lead-to-client conversion and duplicate checks must be preserved and tested.
- Pipeline stages and lead stages are distinct concepts; integration must be explicit rather than silently synchronizing unrelated states.
- Prior read-only production inspection identified a support-ticket SELECT privilege gap and a difference between deployed `workspace-platform` and current source marketing readiness logic. These belong to later cross-module fixes and must be rechecked before deployment.
- Migration history has recovered SQL files and version differences; do not infer missing migrations from filename counts alone. Reconcile migration content and ledger before applying anything.

## Part 2 — Clients: acceptance gates
- [ ] Existing UI, routes, permissions, and data flows mapped.
- [ ] Existing client fields and production schema reconciled.
- [ ] Customer/company/contact model avoids accidental duplicate entities.
- [ ] Create, read, update, archive/delete behavior is explicit and tested.
- [ ] Duplicate detection is international-aware and avoids false positives.
- [ ] Client profile shows relevant activity and related business records.
- [ ] Invoice and quotation handoff uses a stable customer identity and preserves country/tax context.
- [ ] Search, filters, sorting, pagination, and saved views work on real records.
- [ ] Bulk operations are permission-checked, confirmed, and auditable.
- [ ] Workspace isolation and RLS/Edge Function authorization verified.
- [ ] Desktop and mobile UI use existing Plivex design tokens and teal identity.
- [ ] Regression tests cover existing CRM, invoices, quotations, and lead conversion.
- [ ] CI, build, static analysis, and relevant integration/browser tests pass.

## Part 2 — Current implementation status

### Implemented on `feat/customer-ultimate`
- Added shared client directory filtering and sorting: all, companies, individuals, records with email, and records with phone; normalized name sorting and newest-first sorting when timestamps exist.
- Added CSV export with field quoting and spreadsheet-formula neutralization.
- Added the same client filters and export action to both the dashboard CRM and Workspace CRM client views.
- Closed a parity gap found during final acceptance: the Dashboard CRM Clients list previously relied on local-only client persistence. It now loads canonical workspace clients and routes create/update/delete through the authenticated workspace-records API, with admin/manager UI controls and explicit loading/error states.
- Added Workspace CRM customer 360 disclosure with contact details, linked leads, direct email/call actions, ticket navigation, and customer task visibility.
- Added a new workspace-scoped client activity timeline migration with note/call/email/meeting/task/follow-up types, due dates, completion timestamps, creator attribution, composite client/workspace foreign key, indexes, and role-based RLS.
- Added activity timeline logging and follow-up completion UI inside Customer 360.
- Added linked invoice and quotation summaries plus a Create invoice handoff from the canonical client record.
- Added a Create quotation action from each client profile; quotation modal, workspace records API, and store mapper now carry the canonical `client_id` end to end.
- Added a workspace-authorized invoice-to-client linking RPC; the save-invoice Edge Function now links a unique existing CRM client for all countries and preserves non-India draft auto-creation only for admin/manager roles. Ambiguous matches fail closed and a customer-link warning is returned without falsely reporting the invoice save as failed.
- Added migration `20261217123000_customer_invoice_client_link.sql`; it verifies the authenticated workspace, invoice ownership, client workspace, and role before linking.
- Added duplicate checks to both client forms.
- Routed Workspace CRM client create/update through the authenticated `workspace-records` Edge Function instead of direct table writes.
- Added workspace-scoped server-side duplicate validation for client create/update, using normalized email, phone digits, and contact/company matching. Existing record is excluded during edits.
- Added Node tests for client filters, sorting, CSV formula safety, duplicate matching, and source-level cross-surface/API contracts.

### Part 2 verification status
- [x] Production client schema inspected; existing supported fields retained (no speculative schema expansion).
- [x] Client directory filtering, sorting, and CSV export implemented in both CRM surfaces.
- [x] Dashboard CRM now loads clients from the authenticated workspace-records API and persists create/update/delete operations server-side; admin/manager controls are enforced in the UI and API.
- [x] Customer 360 details, related leads, linked invoice/quotation summaries, and Create invoice handoff implemented in Workspace CRM.
- [x] Workspace-scoped server-side duplicate guard added to the authenticated records API; ambiguous matches are rejected.
- [x] Client activity timeline schema, RLS policies, and logging/completion UI added on the feature branch.
- [x] Pure helper behavior manually exercised with Node assertions (filtering, sorting, CSV quoting/formula neutralization, and duplicate matching).
- [x] Final CI, build, lint, type-check, CodeQL, migration validation, Global Foundation CI, and preview deployment passed on the current feature branch.
- [x] Dedicated migration-branch validation and automated desktop/mobile browser smoke tests passed.
- [ ] Supabase Edge Function deployment and production behavior are not verified; no production function or migration was deployed by this branch work.
- [ ] Customer Portal identity reconciliation still needs end-to-end review in the later portal integration part.

### 2026-12-17 — Dashboard Clients persistence parity fix\n- Replaced local-only Dashboard CRM client loading and mutations with the authenticated `workspace-records` API.\n- Added explicit loading and error states, role-gated add/edit/delete controls, and server-backed deletion.\n- Added source-contract coverage for list/create/update/delete and role enforcement.\n- CI, migration validation, CodeQL, and preview workflows were triggered against the new exact branch head; results are pending.\n\n### 2026-12-17 — Branch and benchmark baseline
- Created `feat/customer-ultimate` from `main` at `280aed3740da593efe01692c3afe6d5f27105d9e`.
- Completed initial capability research using official Salesforce, Microsoft Dynamics 365, HubSpot, Zoho, and Pipedrive material.
- All implementation commits so far are isolated to `feat/customer-ultimate`; `main` and production data have not been modified.
- Part 2 implementation is complete on the feature branch; live signed-in workspace acceptance remains outstanding.


## Part 3 — Leads: implementation delivered on feature branch

### Implemented
- Reused the existing Main Workspace lead table, RLS policies, employee ownership rules, contact-match RPC, conversion RPC, activity/reminder system, configurable CRM stages, and audit trigger. No parallel lead store or replacement CRM was introduced.
- Added deterministic, explainable lead scoring using six visible data signals: email (15), phone (20), company (15), requirement (20), potential value (20), and scheduled next follow-up (10). The score is a completeness/qualification heuristic, not a prediction or AI probability.
- Lead cards now show the earned scoring signals and score breakdown; the same scoring helper is used when saving leads.
- Added lead views for all leads, the current user's leads, unassigned leads, overdue follow-ups, and high-score leads (70+), while preserving workspace/RLS visibility.
- Added admin-controlled lead reassignment using the existing authenticated `getWorkspaceTeam` directory; only active workspace members can be selected, and non-admin users retain existing lead ownership. The owner is shown on each lead card.
- Wired the existing `lost_reason` field into lead creation/editing and stage changes. A reason is required before a lead can enter a lost stage, and the reason is visible in the selected lead record.
- Preserved duplicate-contact review, canonical client linking, existing atomic lead-to-client conversion, owner assignment at creation, currency, source attribution, follow-up scheduling, activity completion, and reminder opt-out.
- Added unit tests for scoring weights, earned/missing factors, lead filters, overdue handling, and source-level UI contracts.

### Verification gates
- [x] Existing lead lifecycle and security architecture inspected before changes.
- [x] Explainable scoring helper and unit tests added.
- [x] Lead filters added without changing underlying workspace data access.
- [x] Lost-reason requirement wired to the existing database field and custom lost-stage configuration.
- [x] Existing employee ownership and manager/admin policies retained; no new permission bypass or direct production mutation added.
- [x] Current-head CI, lint, type-check, standard/unified builds, CodeQL, migration validation, Global Foundation CI, and preview deployment passed on code commit `11e43afc8526d70ba88352a1367fdb959154a8db`.
- [x] Automated public/authenticated route smoke tests and migration-branch desktop/mobile browser smoke tests passed.
- [ ] Real signed-in workspace acceptance with actual team members and lead records remains separate; no live customer data was changed.
- [ ] Real signed-in workspace testing remains a separate production-like acceptance step; no live customer data was changed.
- [ ] No production migration or Edge Function deployment was performed.

### 2026-12-17 — Part 3 implementation
- Added `src/global/crm/lead-management.js` and `lead-management.test.mjs`.
- Updated `WorkspaceCRMPanel.jsx` to use explainable scoring, lead views, and required loss reasons.
- Added CRM source-contract coverage for the new lead behavior.
- All work remains isolated to `feat/customer-ultimate`; PR #464 stays draft and unmerged.


## Part 4 — Pipeline: implementation complete on feature branch

### Existing capability audit and delivered behavior
- Reused the existing workspace-scoped `workspace_sales_pipelines` and `workspace_sales_deals` model; deals remain linked to canonical workspace leads rather than duplicating customer identity or deal value.
- Configurable pipeline names, ordered stages, open/won/lost outcomes, stage probability defaults, required-field gates, scoring weights, assignment pools, and optional public lead capture remain backed by the existing authenticated RPCs.
- Server-side pipeline configuration validates stage definitions, scoring keys, assignment-pool membership, and protects stages that still contain active deals.
- Server-side deal saves validate workspace permissions, lead/pipeline membership, required stage fields, lost reasons, active owner membership, and assignment rotation. Saves are idempotent using a caller request key.
- Deal updates preserve expected close date, probability, owner, lost reason, and canonical lead linkage. Won/lost outcomes force 100%/0% probability.
- Stage transitions append rows to the workspace-scoped stage-history table. Authenticated clients have read-only access; history is not directly mutable by clients.
- Pipeline reporting provides currency-separated weighted value, salesperson totals, explainable qualification score, lost-reason summaries, and funnel conversion based on audited stage visits.
- Existing deal health UI had been checking a `risk` property that the report RPC did not return. Added `src/global/crm/pipeline-health.js` to derive overdue and 14+-day stale open-deal alerts from persisted deal timestamps and the report's canonical deal summaries. Closed deals are excluded and overdue status takes precedence.
- Added deterministic unit coverage for overdue, stale, closed, missing-summary, and configurable staleness-window cases.

### Verification gates
- [x] Existing pipeline schema, RPCs, UI, stage history, permissions, report and funnel contracts audited before changing code.
- [x] Pipeline deal health calculation and unit tests added.
- [x] `npm run test:global` passed on exact head `7f980668ec931ae611040aa61b485d5cf7ab9dba`.
- [x] Lint, type-check, standard build, unified single-app build, and mocked public/authenticated browser workflows passed on the same head.
- [x] Migration-branch validation, Edge Function type checks, desktop/mobile browser smoke tests, CodeQL, Global Foundation CI, and PR preview deployment passed on the same head.
- [ ] Real signed-in workspace acceptance with production-like users and records remains separate; no live customer data was changed.
- [ ] No production migration or Edge Function deployment was performed.

### 2026-12-17 — Part 4 pipeline health correction
- Added `src/global/crm/pipeline-health.js` and `pipeline-health.test.mjs`.
- Updated `WorkspacePipelines.jsx` to use persisted deal timestamps for overdue and stale alerts instead of relying on a report field that does not exist.
- Final CI head: `7f980668ec931ae611040aa61b485d5cf7ab9dba`; all five workflows succeeded.
- PR #464 remains draft/open and unmerged. All work remains on `feat/customer-ultimate`.


## Part 5 — Forecast + Campaigns: implementation delivered; final verification pending

### Forecast implementation
- Preserved the existing workspace-authorized, currency-separated 3-month cash-flow forecast. The underlying projection continues to use open receivables and supplier balances by due month, plus completed-month expense history; missing expense coverage remains unknown rather than being silently treated as zero.
- Added workspace-scoped persisted forecast scenarios with independent receivables, supplier-payables, and expense percentage assumptions, bounded to -100% through +300%.
- Added workspace-scoped monthly net-cash targets keyed by month and ISO currency code. Saving the same month/currency updates the existing target rather than creating duplicates.
- Added server-side role checks for admin/manager/accountant, RLS with direct client table access revoked, RPC-only writes, and audit events for scenario and target changes.
- Added scenario comparison, target variance, create/update/delete controls, and month/currency-specific target controls to `WorkspaceAnalyticsPanel.jsx`.
- Added pure scenario projection helper and tests. Currency is part of the target key; no FX conversion or mixed-currency netting is implied. Unknown baseline expense history remains unknown in scenarios.

### Campaign implementation review and reliability correction
- Audited existing audiences, templates, consent/suppression, campaign drafts, send approvals, A/B experiments and variants, trigger-event capture, invoice attribution, unsubscribe, and provider delivery path.
- Fixed the campaign loader so a failed source query cannot be shown as a legitimate empty audience/campaign list. It now fails closed and asks the user to retry rather than displaying partial records.
- Hardened campaign-results loading with busy/error handling.
- Added source-contract tests for workspace loading, provider workspace binding, permissions, fail-closed WhatsApp delivery, approval/consent/daily-cap gates, and A/B allocation/channel contracts.
- Existing delivery remains intentionally provider-gated: Email requires a reviewed workspace/country sender configuration and provider credentials; WhatsApp marketing is explicitly disabled until its provider integration and approval are configured. Event triggers enter a review queue and do not bypass consent or approval.

### New files / migration
- `src/global/analytics/forecast-scenarios.js`
- `src/global/analytics/forecast-scenarios.test.mjs`
- `src/global/tests/customer-forecast-plans.test.mjs`
- `src/global/tests/customer-marketing-delivery.test.mjs`
- `supabase/migrations/20261217183000_customer_forecast_scenarios.sql`
- Extended `supabase/tests/main-workspace-cashflow-forecast.integration.sql` to cover scenario/target persistence, target upsert, workspace isolation, and revoked direct writes.

### Verification gates
- [x] Global tests, lint, typecheck, standard/unified builds, mocked authenticated browser workflows, migration validation, CodeQL, Global Foundation CI, and PR preview deployment all passed on code head `93eacf1e1df94a1ee388d196df8be6e4b78fa368`.
- [x] Forecast scenario/target SQL integration and marketing trigger-event review integration both passed in the disposable PostgreSQL migration replay.
- [ ] Real signed-in workspace acceptance and provider credentials/country review remain separate from mocked CI; no live marketing messages have been sent.
- [x] No production migration or Edge Function deployment was performed.


### Part 5 final verification — 2026-12-17
- Forecast scenario and monthly target integration assertions passed, including global workspace membership access, cross-workspace denial, target upsert, and direct-write privilege denial.
- Marketing integration assertions passed, including consent/approval flow, workspace isolation, trigger-event review, and duplicate-review rejection.
- CI, migration-branch validation, Global Foundation migration replay, CodeQL, and Cloudflare PR preview all passed on `93eacf1e1df94a1ee388d196df8be6e4b78fa368`.
- Added audited trigger-event review migration `supabase/migrations/20261217184500_customer_marketing_event_review.sql`; UI now supports Mark reviewed and Skip event without sending messages.
- Email delivery remains conditional on the correct workspace sender, provider credentials, and country review. WhatsApp marketing remains disabled until provider approval/configuration; no live messages were sent.
- Real signed-in workspace acceptance remains outstanding. PR #464 stays draft/open/unmerged; no production deploy was performed.


## Part 6 — Tickets + Customer Portal: existing production foundation audited

### Verified existing implementation (reused; no duplicate system created)
- The authenticated `/customer-portal` route is already registered in `src/App.jsx` and renders `CustomerPortalPage.jsx`.
- Customer identity is based on a verified Supabase Auth user and an explicit `global.customer_portal_access` grant. The grant function requires an active owner/admin membership, an active CRM client, a confirmed customer email, and an exact email match before granting access.
- Customer portal listing checks the confirmed email, active grant, and current email-to-client match again before returning issued invoices and shared quotations. Draft invoices/quotes are excluded.
- The customer portal already mounts `CustomerSupportPortal.jsx` for each granted workspace/client. It uses `main_workspace_support_portal` for list, thread, create and reply; the RPC revalidates the grant, isolates workspace/client/ticket, hides internal messages, applies idempotency keys, limits daily ticket creation, and blocks replies to resolved tickets.
- Workspace staff support already exists at `/workspace/support`, backed by `main_workspace_support_command`. It includes assignment, priority, status, tags, canned replies, linked invoice/order validation, portal replies, and audit events.
- Support SLA escalation is implemented by `main_workspace_support_sla_sweep`; production function definition confirms it assigns overdue tickets to active admin/manager members and records audit events.
- Support tables have RLS enabled and authenticated direct writes are not granted. The support operations are routed through permission-checking security-definer RPCs.
- Customer portal documents are returned through the existing customer-identity-gated RPC; only issued/partially-paid/paid/overdue invoices and sent/accepted/rejected/expired quotations are included.

### Part 6 verification boundary
- [x] Existing customer portal route and UI integration inspected.
- [x] Existing customer grant and document-list RPCs inspected in production.
- [x] Existing customer support portal RPC inspected in production.
- [x] Existing staff support command and customer-history RPCs inspected in production.
- [x] Existing support table RLS and authenticated table grants inspected in production.
- [x] Existing SLA sweep function inspected in production.
- [ ] Real signed-in customer and staff acceptance test remains outstanding; no test customer account was impersonated and no live ticket/message was created.
- [ ] Secure customer attachment/document download path still needs a dedicated acceptance review before claiming attachment support; current customer portal scope verified here is invoices, quotations and contracts.
- [ ] No production migration or Edge Function deployment was performed by this audit.

### Marketing provider configuration handoff — 2026-12-19
- The feature branch uses Brevo for email delivery, not the previous Resend integration.
- Runtime expects `BREVO_API_KEY`, `MARKETING_MAIL_FROM`, `MARKETING_SENDER_ADDRESS`, and `MARKETING_REVIEWED_COUNTRIES`.
- User reports that marketing secrets have now been added in Supabase. Secret values are intentionally not read or exposed. Runtime readiness still requires an authenticated campaign readiness check; no live marketing message was sent.
- WhatsApp marketing remains explicitly disabled; transactional WhatsApp is separate and is not enabled by these email settings.


### 2026-12-19 — Part 6 support read-policy gap correction
- Production catalog inspection confirmed RLS is enabled on the four support tables and authenticated direct writes are revoked, but the staff-facing SELECT policies were absent. As a result, the existing `WorkspaceSupport` UI could not reliably read ticket lists, threads, tags or canned replies through its authenticated queries.
- Added `20261219160000_customer_support_staff_read_policies.sql` on `feat/customer-ultimate`. It grants SELECT visibility only when `business_access.support_permission(workspace_id,'support.read')` succeeds. Customer portal access continues through its separate identity-checked security-definer RPC; no broad customer table policy was added.
- Added `supabase/tests/customer-support-read-policies.integration.sql` to assert the four policies, RLS enablement and continued absence of authenticated direct ticket writes.
- This migration is branch-only and has not been applied to production. Migration replay/CI has not yet run for the new head; the PR remains draft and unmerged.
