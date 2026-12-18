# Module ownership map

This is a navigation aid by capability, not a complete import graph or proof that each listed path is the only implementation.

| Capability | Current primary locations | Ownership rule |
| --- | --- | --- |
| App shell and routes | src/App.jsx, src/main.jsx, src/components/AppLayout.jsx | Route composition stays at app boundary; feature logic belongs with its domain. |
| API and auth adapters | src/api/, src/lib/AuthContext.jsx | Keep transport/auth boundaries centralized; preserve compatibility facade. |
| Main Workspace and country onboarding | src/components/global/UnifiedWorkspaceOnboarding.jsx, src/lib/workspace.js, src/global/core/, src/global/countries/ | Main Workspace is the only active workspace model. Country selects regional behavior within it. |
| Customers and CRM | src/components/dashboard/CrmTab.jsx, src/components/workspace/WorkspaceCRMPanel.jsx, src/pages/ClientDatabase.jsx | Confirm active route and API owner before adding another CRM implementation. |
| Catalog and inventory | src/components/dashboard/StockTab.jsx, workspace panels, inventory Edge Functions and tests | Keep stock movements and inventory writes on trusted server paths. |
| Purchasing and suppliers | Dashboard/workspace purchasing panels, supplier portal components, related Edge Functions | Reuse existing purchase-order, supplier and goods-receipt contracts. |
| Sales, invoices and quotations | src/components/dashboard/SalesTab.jsx, src/components/invoice/, src/pages/InvoiceHistory.jsx, invoice/quotation Edge Functions | Keep document calculations and writes on tested canonical paths. The invoice desk route composes UI; `InvoiceEditor.jsx` owns invoice form controls, `InvoicePreview.jsx` owns preview rendering, `InvoiceDialogs.jsx` owns invoice dialogs, and `src/lib/invoice-document-utils.js` owns pure formatting/total/phone helpers. |
| Accounting and banking | src/components/global/GlobalAccountingPanel.jsx, src/components/workspace/WorkspaceBankAccounting.jsx, src/global/banking/, accounting Edge Functions | “Global” in a module name does not mean a separate Global Workspace. Verify route usage. |
| Tax and country compliance | src/global/tax/, src/components/invoice/GlobalTaxEditor.jsx, supabase/functions/_shared/tax/, save-invoice local tax copies | Country-aware tax domain. Compare frontend/server responsibilities before sharing or consolidating code. |
| Payments and subscriptions | Payment adapters in src/lib/, payment/subscription Edge Functions, webhooks | Keep secrets server-side; preserve provider callback and idempotency contracts. |
| Team, roles and presence | src/components/team/, access guards, team Edge Functions, RLS policies | UI role checks are not authorization; server and database enforce access. |
| Projects and tasks | `src/components/workspace/tasks/`, `src/components/workspace/WorkspaceSearch.jsx`, Business OS task migration | Main Workspace Team permissions control visibility. Authenticate task mutations through the task command and record writes in the shared audit log. |
| CRM pipelines | WorkspaceCRMPanel, WorkspacePipelines, PublicLeadForm, sales pipelines migration | Keep the existing lead and activity records. Forecasts group deals by recorded currency. |
| Contracts and signatures | WorkspaceContracts, PublicContractSignature, workspace-platform and contract migration | The team reviews a fixed version. The signer receives an expiring link. Signed evidence uses the shared Document Vault. |
| Support tickets | `src/components/workspace/WorkspaceSupport.jsx`, `CustomerSupportPortal.jsx`, support migration | Staff use Team permissions. Portal access uses the existing verified customer grant and filters internal notes before returning a thread. |
| Reports and analytics | Dashboard/report components, src/global/analytics/, Nova analytics modules, `src/components/workspace/WorkspaceOperationalInsights.jsx`, `supabase/functions/_shared/operational-insights.mjs` | Keep metric definitions consistent; server-side scheduled and on-demand scans share the canonical pure insight engine. Persisted alerts are exposed through workspace-role-checked RPCs. |
| Plivex Nova | src/lib/assistant-*.mjs, supabase/functions/assistant-chat/, assistant-confirm/, supabase/functions/_shared/assistant-*.mjs | Planner, tool registry, policy, validation and confirmation flows remain explicit and testable. |
| Shared UI primitives | src/components/ui/ | Keep generic UI here; domain-specific widgets stay with their feature. |
| Database and schema | supabase/migrations/, supabase/tests/ | Migration history is immutable; schema changes require forward migration and policy tests. |

## Legacy and active naming
- src/global/GlobalApp.jsx is the old standalone Global Workspace UI. Current src/App.jsx does not mount it; current tests assert the unified Main Workspace shell. Do not extend it.
- src/components/global/UnifiedWorkspaceOnboarding.jsx is active Main Workspace onboarding despite its directory name.
- src/global/tax/, country registries, currency and localization modules are active shared multi-country logic.
- GlobalTaxEditor, GlobalAccountingPanel and global-* Edge Functions must be assessed by real call sites; names alone do not classify them as retired.

Before creating a module, identify its existing owner and confirm whether a canonical service already exists.


| Capability | Additional focused owner | Ownership rule |
| --- | --- | --- |
| Dashboard sales and quotations | `src/components/dashboard/SalesTab.jsx`, `src/components/dashboard/sales/QuotationModal.jsx` | SalesTab owns list actions and orchestration; QuotationModal owns quotation creation form state/UI. Keep save authorization and persistence in the parent callback. |
| Nova conversation parsing | `supabase/functions/_shared/assistant-conversation-parsers.mjs` | Pure conversation-to-draft parsing only; never writes records. |
| Nova action validation and summaries | `supabase/functions/_shared/assistant-action-validation.mjs` | Pure proposal validation/summary normalization only; it does not authorize or write. `assistant-chat` still applies context checks and `assistant-confirm` remains the write boundary. |
| Nova confirmation validation | `supabase/functions/assistant-confirm/index.ts`, `supabase/functions/_shared/assistant-*-validation.mjs` | Confirmation re-validates draft actions on the server before writes. Do not move authorization or persistence into browser code. |
| Nova memory and document retrieval | `supabase/functions/_shared/assistant-memory-retrieval.mjs`, `assistant-document-knowledge.mjs`, `supabase/functions/assistant-chat/index.ts`, `supabase/functions/workspace-platform/index.ts`, `src/pages/WorkspacePlatformPage.jsx` | Keep recall/document lookup explicit, bounded and source-labelled. OCR full text requires uploader opt-in; search and unindex must scope to the caller's workspace and creator. |
| Nova relationship graph | `supabase/functions/_shared/assistant-relationship-graph.mjs`, `supabase/functions/assistant-chat/index.ts` | Derive bounded, namespaced edges only from authenticated context snapshots; no database access, graph persistence or write authorization. |


## Pricing and subscription UI
| Capability | Current primary locations | Ownership rule |
| --- | --- | --- |
| Canonical in-app pricing/paywall | `src/lib/paywall.jsx` | Shared pricing experience opened by Dashboard and Invoice Desk through `usePaywall().openPaywall()`. Single source of truth for in-app plans and checkout. |

| Public landing pricing | `src/components/landing/PricingSection.jsx` | Public marketing surface; keep plan facts consistent with the canonical in-app paywall. |


| Capability | Additional focused owner | Ownership rule |
| --- | --- | --- |
| On-demand tax API integration and cache vault | `supabase/functions/tax-api-integration/index.ts`, `supabase/functions/_shared/tax-api-integration-core.mjs`, `supabase/migrations/20261215000400_part2_api_integration_cache_vault.sql` | The Edge Function authenticates and resolves Main Workspace membership; providers and cache/quota writes remain server-side. Keep tax-rate reference data separate from product taxability and existing invoice calculation rules. |

## Main Workspace tax gateway

TaxLookup in src/components/workspace/ calls supabase/functions/tax-api-integration/. The invoice and quotation consumers share _shared/tax/api-tax-source-router.mjs. Run `npm run test:tax-vault` on Node 24 and follow the [release gate](../TAX-VAULT-GO-LIVE.md).
