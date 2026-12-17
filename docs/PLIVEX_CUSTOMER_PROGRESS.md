# Plivex Customer Ultimate — Progress Log

## Mission
Complete the existing Customer tab in one isolated feature branch. Preserve working functionality; improve and connect the existing Clients, Leads, Pipeline, Forecast, Campaigns, Tickets, and Customer Portal modules. Do not merge into `main` until the entire Customer ecosystem passes its completion gates.

## Branch contract
- Repository: `pycgamingstudio-sys/Plivex.in`
- Dedicated branch: `feat/customer-ultimate`
- Base commit: `280aed3740da593efe01692c3afe6d5f27105d9e` (main at branch creation)
- One branch for all six execution parts.
- Keep implementation commits and this log on the same branch.
- No intermediate merge to `main`; create a final PR only after all seven modules and cross-module acceptance tests are complete.
- Production data and deployed functions are not changed as part of ordinary branch implementation. Production rollout requires separate migration/function verification.

## Six-part delivery map
1. Existing audit — completed as read-only inspection before branch implementation.
2. Clients — in progress. Existing client directory, data model, lifecycle, contact/company relationships, duplicate controls, activity, invoice/quotation/payment connections, and portal identity mapping.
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

## Progress entries

### 2026-12-17 — Branch and benchmark baseline
- Created `feat/customer-ultimate` from the then-current `main` commit listed above.
- Added this progress log before implementation.
- Completed initial competitor capability research from official Salesforce, Microsoft, HubSpot, Zoho, and Pipedrive material.
- Part 2 implementation has not yet been marked complete. No production data or production functions were changed by this branch setup.
