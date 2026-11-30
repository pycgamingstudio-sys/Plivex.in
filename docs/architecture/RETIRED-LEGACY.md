# Retired Global Workspace concept — compatibility register

## Product status

**Global Workspace is RETIRED as a separate product/workspace concept. Main Workspace is the only active Plivex workspace model.** The same Main Workspace serves all seven supported countries; country code selects regional tax, currency, localization and compliance behavior.

AI agents must not:
- create a new Global Workspace onboarding, route tree, provisioning path or workspace identity;
- add new features to the old standalone Global Workspace UI;
- add new dependencies on `isGlobalWorkspace` as a product model;
- treat the `src/global/` namespace, multi-country tax engine, or every `global-*` endpoint as retired merely because the word “global” appears.

## Retained legacy compatibility — do not bulk-delete

| Path / symbol | Current classification | Handling |
| --- | --- | --- |
| `src/global/GlobalApp.jsx` | LEGACY-REVIEW; old standalone UI | Current unified build uses the shared Main Workspace dashboard. `src/components/HomeGate.jsx` still contains a non-unified `APP_EDITION === "global"` compatibility route. Do not delete until non-unified build/deployment and rollback references are audited. |
| `src/components/global/GlobalInvoicesPanel.jsx` | LEGACY-REVIEW | Imported by GlobalApp; not the current Main Workspace SalesTab. Do not add features here. |
| `src/components/global/GlobalQuotationsPanel.jsx` | LEGACY-REVIEW | Imported by GlobalApp; preserve pending full runtime audit. |
| `src/components/global/GlobalAccountingPanel.jsx` | LEGACY-REVIEW | Imported by GlobalApp; do not confuse with active shared accounting domain logic. |
| `src/components/global/GlobalEnterprisePanel.jsx` | LEGACY-REVIEW | Imported by GlobalApp; active team/permissions surfaces have separate current owners. |
| `src/components/global/GlobalPart4Panel.jsx` | LEGACY-REVIEW | Imported by GlobalApp; current unified warehouse/procurement UI is `src/components/dashboard/IndiaPart4Tab.jsx`. |
| `supabase/functions/global-*/` | INDIVIDUAL REVIEW | Some endpoints are still invoked by active UI/server workflows and may use Main Workspace data. Check invocation sites, config, webhooks and tests before any rename/removal. |
| `src/global/` | ACTIVE SHARED DOMAIN NAMESPACE | Contains current country registry, money, localization, tax, invoices, billing, analytics and tests. Do not retire this directory. |

## Existing compatibility branches

Some legacy server code still contains historical workspace-mode checks (for example `isGlobalWorkspace` in assistant confirmation). These are compatibility code, not an instruction to add another workspace model. Do not change them without tracing the active data model, function callers, tests and rollback requirements.

## Retirement completion criteria

Only consider physical deletion after all are true:
1. No route, lazy import, dynamic import, build edition, workflow or deployment artifact can reach the legacy UI.
2. No client, scheduled job, webhook, external integration or stored workflow calls the legacy endpoint names.
3. All required data and backward compatibility paths are preserved.
4. Current Main Workspace feature coverage replaces every retained UI capability.
5. Regression tests and a rollback plan prove the removal safe.

Until then, keep the concept retired in AI instructions while retaining compatibility files.
