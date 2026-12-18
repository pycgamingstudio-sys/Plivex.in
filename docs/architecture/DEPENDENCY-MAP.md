# Plivex dependency and runtime map

**Reviewed against Main baseline:** `e089acd457f125adeb500e560af1d75dcd4d9028` plus this AI-readiness refactor (2026-11-30). This is a human-reviewed high-level map, not a complete generated import graph.

## Application runtime

```text
src/main.jsx
  └─ src/App.jsx (providers, route registration, auth gates)
       ├─ src/components/HomeGate.jsx (guest / authenticated dashboard selection)
       │    ├─ src/pages/Dashboard.jsx (Main Workspace dashboard)
       │    │    ├─ dashboard tabs (SalesTab, StockTab, PurchaseTab, CRM, Reports, ...)
       │    │    └─ src/components/dashboard/IndiaPart4Tab.jsx (warehouse / purchasing / receipt / transfer UI)
       │    └─ legacy-only GlobalApp branch for non-unified APP_EDITION builds
       └─ route-level pages (invoice builder, history, platform, public links, settings, ...)
```

## Invoice and sales ownership

- Invoice desk route: `src/pages/Home.jsx` orchestrates invoice state, validation, save, PDF and sharing.
- Editor UI: `src/components/invoice/InvoiceEditor.jsx`.
- Preview: `src/components/invoice/InvoicePreview.jsx`.
- Dialogs: `src/components/invoice/InvoiceDialogs.jsx`.
- Country-aware pricing UI: `src/components/invoice/InvoicePricingModal.jsx`.
- Pure invoice formatting/totals/phone helpers: `src/lib/invoice-document-utils.js`.
- Dashboard sales list and parent save/authorization flow: `src/components/dashboard/SalesTab.jsx`.
- Quotation form UI: `src/components/dashboard/sales/QuotationModal.jsx`; parent passes `onSave`, currency/country and plan access callbacks.

## Plivex Nova request / confirmation trust boundary

```text
src/components/AssistantWidget.jsx
  └─ src/lib/assistant-streaming.mjs
       └─ Supabase function: assistant-chat
            ├─ _shared/assistant-conversation-parsers.mjs (pure text -> draft proposal)
            ├─ _shared/assistant-intent-planner.mjs / assistant-tool-registry.mjs
            ├─ _shared/assistant-context-intent.mjs / conversation-context / context-query-plan
            ├─ _shared/assistant-model-router.mjs (provider routing/fallback)
            ├─ _shared/assistant-request-policy.mjs / assistant-rate-limit.mjs
            ├─ _shared/assistant-memory-retrieval.mjs / assistant-document-knowledge.mjs
            ├─ _shared/assistant-relationship-graph.mjs (bounded edges from authenticated snapshots; no authority)
            └─ workspace-platform (explicitly opted-in OCR document search/unindex; caller JWT + creator/workspace checks)
            ├─ _shared/assistant-*-validation.mjs (proposal validation)
            └─ _shared/assistant-observability.mjs / metric persistence / SLO alerting

Pending draft + explicit user confirmation
  └─ Supabase function: assistant-confirm
       ├─ re-validates each action using _shared validators
       ├─ applies workspace action guards and authenticated user context
       └─ performs permitted database writes and returns verified outcome
```

**Invariant:** assistant-chat may propose actions; only assistant-confirm is the write-confirmation boundary. Never move privileged writes or authorization into the browser or the chat proposal stage.

## Supabase runtime and deployment

- `supabase/functions/<name>/index.ts` is the top-level Edge Function entrypoint. Its directory name is a stable endpoint contract.
- `supabase/config.toml` carries per-function `verify_jwt` overrides. Consult EDGE-FUNCTION-CATALOG.md and the actual config before changing any endpoint.
- `verify_jwt = false` endpoints rely on handler-level verification such as webhook HMAC signatures, single-use token hashes, signed links or API keys. The gateway flag is not a substitute for those checks.
- `supabase/functions/_shared/` is the canonical shared server module location. Function-local `_shared/`, `source/index.ts` and `deployed-vN.ts` copies may be packaging snapshots; preserve until deployment consumers are proven.
- Frontend code uses `src/api/` adapters and `src/lib/` auth/workspace services. Edge Functions must not import browser application source; browser code must not import Edge Function source.
- Applied SQL history lives in `supabase/migrations/`; recovered remote migration snapshots live in `supabase/recovered_remote_migrations/`. Both are historical records, not a cleanup target.

## Main Workspace operational business intelligence

```text
Main Workspace Dashboard / Business Analytics
  └─ WorkspaceOperationalInsights
       ├─ sweep-workspace-business-insights (valid user JWT + active workspace membership)
       │    └─ canonical _shared/operational-insights.mjs
       └─ main_workspace_list_business_insights / main_workspace_acknowledge_business_insight

pg_cron (every six hours)
  └─ sweep-workspace-business-insights (private RLS-locked cron secret)
       ├─ scans each Main Workspace with service-role queries scoped by workspace_id
       ├─ canonical _shared/operational-insights.mjs
       └─ persist_workspace_business_insights (service-role-only persistence)
```

**Invariant:** the browser never reads or writes the insight storage table directly. Authenticated refreshes validate the bearer JWT and active workspace membership server-side; scheduled sweeps use a Vault-backed cron secret. Persisted alerts are workspace-scoped and exposed only through role-checked RPCs. Signals recommend actions; Nova's existing assistant-confirm boundary remains the only write-execution path and requires explicit user confirmation.

## Country and tax boundaries

- Main Workspace is shared across IN, US, GB, AE, CA, AU and SG. Workspace country selects regional behavior; it does not select a separate Global Workspace product.
- Frontend country/tax behavior is in `src/global/countries/`, `src/global/money/`, `src/global/localization/` and `src/global/tax/`.
- Server invoice tax behavior is bundled under `supabase/functions/save-invoice/_shared/tax/`. Exact copies exist for several tax modules; see DUPLICATE-REVIEW.md. Do not unify frontend/server imports blindly because their runtime and deployment boundaries differ.

## On-demand external tax API integration

```text
Authenticated Main Workspace user action
  └─ tax-api-integration (verify_jwt=true; server resolves profiles.workspace_id + active workspace_members)
       ├─ TaxAutomator (US/CA sales-tax rate lookup)
       ├─ Avatcado (GB/AU rates and eligible registry checks)
       ├─ rel.tax (seven-country income/take-home calculation)
       └─ tax-api-integration/gateway.ts
            ├─ api_cache_vault (workspace/provider/input SHA-256 identity, 30-day TTL)
            ├─ api_usage_monthly (atomic shared provider quota reservation)
            └─ audit_logs (append-only request outcomes)
```

**Invariant:** provider credentials and all cache/quota tables are server-only. Fresh cache hits never call providers. Expired entries refresh under an atomic lease; provider failure or quota exhaustion returns an existing stale payload with an explicit degraded marker. Avatcado rates are reference data, not product taxability rules. TaxAutomator project_id must match the configured project before caching.

## Direction of dependency

- UI/pages may depend inward on domain modules and API adapters.
- Pure domain foundations must not depend on React components, pages, API transport or infrastructure.
- Edge Functions may depend on their own shared server modules and external packages, never on browser UI modules.
- Shared modules must not import their consumers. Avoid circular dependencies and hidden cross-domain writes.
- Update this map when ownership or runtime edges change. Use the architecture guard in CI for enforceable dependency rules.
