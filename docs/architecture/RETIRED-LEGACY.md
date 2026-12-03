# Retired Global Workspace concept — compatibility register

## Product status

**The former standalone Global Workspace application is RETIRED. Main Workspace is the only active Plivex workspace product.** The same Main Workspace serves all seven supported countries; country code selects regional tax, currency, localization and compliance behavior.

The retired standalone UI is no longer mounted: the non-unified legacy Global edition landing gate displays a read-only retirement notice instead of importing or rendering `src/global/GlobalApp.jsx`. This is a product-level retirement, not a deletion of historical code or data.

AI agents must not:
- create or revive a separate Global Workspace onboarding, route tree, provisioning path or workspace identity;
- add new features to the old standalone Global Workspace UI;
- import or mount `src/global/GlobalApp.jsx` from active application routes;
- add new dependencies on `isGlobalWorkspace` as a product model;
- treat the `src/global/` namespace, multi-country tax engine, or every `global-*` endpoint as retired merely because the word global appears.

## Critical distinction: active Global-country workspaces

The Global-country workspaces available inside the unified Main Workspace are **ACTIVE** and must continue to work. Their shared country behavior, authorized data access and analytics are not the retired standalone product.

In particular, preserve the non-India Main Workspace analytics bridge in `src/nova/plivexOverview.js` (`legacy_global_workspace_id` and `global_workspace_nova_analytics`) unless a separate, explicit migration proves it is no longer required. Do not disable it as part of standalone UI retirement.

## Retained legacy compatibility — do not bulk-delete

| Path / symbol | Current classification | Handling |
| --- | --- | --- |
| `src/global/GlobalApp.jsx` | RETIRED UI; retained source | No active route may import or mount it. Keep source temporarily for rollback/reference until a separate deletion audit is approved. |
| `src/components/global/GlobalInvoicesPanel.jsx` | LEGACY-REVIEW | Imported only by retained GlobalApp source; not the current Main Workspace SalesTab. Do not add features here. |
| `src/components/global/GlobalQuotationsPanel.jsx` | LEGACY-REVIEW | Imported only by retained GlobalApp source; preserve pending full runtime audit. |
| `src/components/global/GlobalAccountingPanel.jsx` | LEGACY-REVIEW | Imported only by retained GlobalApp source; do not confuse with active shared accounting domain logic. |
| `src/components/global/GlobalEnterprisePanel.jsx` | LEGACY-REVIEW | Imported only by retained GlobalApp source; active team/permissions surfaces have separate current owners. |
| `src/components/global/GlobalPart4Panel.jsx` | LEGACY-REVIEW | Imported only by retained GlobalApp source; current unified warehouse/procurement UI is `src/components/dashboard/IndiaPart4Tab.jsx`. |
| `supabase/functions/global-*/` | INDIVIDUAL REVIEW | Some endpoints still serve active Main Workspace Global-country workflows and analytics. Check invocation sites, config, webhooks and tests before any rename/removal. |
| `src/global/` | ACTIVE SHARED DOMAIN NAMESPACE | Contains current country registry, money, localization, tax, invoices, billing, analytics and tests. Do not retire this directory. |

## Existing compatibility branches

Some backend compatibility code still contains historical workspace-mode checks or Global schema adapters. These are not permission to revive the standalone UI, nor are they proof that all Global-named code is retired. Preserve active Main Workspace country behavior and trace callers before changing any adapter, RPC, Edge Function or schema object.

## Retirement completion criteria

Physical deletion of retained source or backend compatibility is a separate task. Only consider it after all are true:
1. No route, lazy import, dynamic import, build edition, workflow or deployment artifact can reach the legacy UI.
2. No client, scheduled job, webhook, external integration or stored workflow calls the legacy endpoint names.
3. All required data and backward compatibility paths are preserved.
4. Current Main Workspace feature coverage replaces every retained UI capability.
5. Regression tests and a rollback plan prove the removal safe.

Until then, keep the standalone product retired and its compatibility files inert.
