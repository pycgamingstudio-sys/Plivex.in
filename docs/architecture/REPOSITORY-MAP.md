# Plivex repository map

**Snapshot:** Main baseline `e089acd457f125adeb500e560af1d75dcd4d9028` plus this AI-readiness refactor, inspected 2026-11-30. Counts are a point-in-time Git tree inventory, not a quality score.

## Inventory
| Measure | Count |
| --- | ---: |
| Git tree entries | 1,072 |
| Files | 956 |
| Directories | 116 |
| Files under src/ | 377 |
| Files under supabase/functions/ | 235 |
| Top-level Edge Function index.ts entrypoints | 67 |
| SQL files under supabase/migrations/ | 136 |
| Test-named files (path/name heuristic) | 226 |

“Test-named” is a path/filename count, not proof that all tests execute or pass.

## Current frontend layout
| Path | Responsibility / guidance |
| --- | --- |
| src/App.jsx, src/main.jsx | Application bootstrap, route composition and providers. |
| src/api/ | Backend transport and authentication adapters; preserve compatibility facade. |
| src/pages/ | Route-level screens and page composition. |
| src/components/ | Shared and feature UI. Subfolders include dashboard/ (including dashboard/sales/), global/, invoice/, team/, ui/ and workspace/. |
| src/lib/ | Shared application services, auth context, query client, workspace helpers, integrations and UI utilities. |
| src/global/core/ | Country/edition selection and shared core rules. |
| src/global/countries/ | Country registry, capabilities and country experience. |
| src/global/money/, src/global/localization/ | Currency precision, formatting and localization. |
| src/global/tax/ | Active multi-country tax, invoice and registration rules. |
| src/global/analytics/, banking/, billing/, invoices/ | Shared business capability modules. |
| src/components/workspace/WorkspaceOperationalInsights.jsx | Main Workspace proactive business-signal feed; uses authenticated server refresh and role-checked alert RPCs. |
| src/global/tests/ | Tests for shared multi-country, workspace, tax and business behavior. |

**Important:** src/global/ is an active code namespace. It is not synonymous with the retired standalone Global Workspace product concept. Do not rename or retire this directory wholesale.

## Current Supabase layout
| Path | Responsibility / guidance |
| --- | --- |
| supabase/functions/<name>/index.ts | Deployed Edge Function entrypoints. Confirm deployment references before moving or renaming. |
| supabase/functions/_shared/ | Shared server-side modules and tests, including the canonical pure operational-insight engine. |
| supabase/functions/<function>/_shared/ | Function-local compatibility/deployment copies; compare behavior and packaging before consolidation. |
| supabase/migrations/ | Ordered migration history. Applied migrations are immutable. |
| supabase/recovered_remote_migrations/ | Recovered historical SQL source archive; not ordinary executable migrations. |
| supabase/tests/ | Database/security regression probes and SQL tests. |

## Repository root
- package.json, package-lock.json: scripts and dependency lock.
- vite.config.js, wrangler*.jsonc, netlify.toml, vercel.json: build/deployment configuration surfaces. Confirm active ownership before consolidation.
- .github/workflows/: CI, security and deployment automation.
- scripts/: repository hygiene, architecture, migration and Nova verification.
- docs/: product, implementation, audit and operational documents.
- public/ and root image/icon files: static assets; verify references before relocation.

## Recommended future direction (not a bulk-move instruction)
The intended direction is a modular monolith with explicit domain ownership:
- src/app/: bootstrap, routing and providers.
- src/domains/<domain>/: cohesive feature UI, schemas, hooks, services and tests.
- src/shared/: genuinely cross-domain UI primitives and utilities.
- src/infrastructure/: API, Supabase and external-provider adapters.

Do not create these folders empty or move the current tree in one pass. Establish import/dependency maps and migrate one bounded domain at a time with tests and compatibility facades.

## Known refactor leads (not deletion instructions)
- Oversized page and Edge Function files need cohesion/import/side-effect analysis before extraction.
- Same-blob files exist in several areas, including assistant validation, tax and payment/deployment snapshots. A matching hash is only an investigation lead.
- Several root deployment/configuration surfaces exist; active ownership is not inferred from presence.
- Legacy Global Workspace UI and active shared multi-country domain code must be classified separately.

See MODULE-OWNERSHIP.md, WORKSPACE-LIFECYCLE.md and AI-REFACTOR-PLAYBOOK.md.


## AI navigation and dependency references
- [DEPENDENCY-MAP.md](./DEPENDENCY-MAP.md) — reviewed high-level runtime/import boundaries; not a generated exhaustive graph.
- [EDGE-FUNCTION-CATALOG.md](./EDGE-FUNCTION-CATALOG.md) — top-level deployable Edge Function entrypoints and gateway JWT override inventory.
- [DUPLICATE-REVIEW.md](./DUPLICATE-REVIEW.md) — exact Git-blob duplicate groups, with safe handling classifications; none are auto-deleted.
- [TESTING-GUIDE.md](./TESTING-GUIDE.md) — focused and full verification commands.
- [AI-TASK-BENCHMARK.md](./AI-TASK-BENCHMARK.md) — repeatable manual benchmark for real AI repository-navigation tasks.
- [RETIRED-LEGACY.md](./RETIRED-LEGACY.md) — retired Global Workspace concept and retained legacy compatibility files.
- [AI-REFACTOR-PLAYBOOK.md](./AI-REFACTOR-PLAYBOOK.md) — required process before moving, splitting, consolidating or deleting modules.

## Current large-file guidance
- Active invoice desk: `src/pages/Home.jsx` is the route/orchestration shell; editor, preview, dialogs, pricing, and pure document helpers are in dedicated modules.
- Active dashboard sales: `src/components/dashboard/SalesTab.jsx` owns sales list and orchestration; `src/components/dashboard/sales/QuotationModal.jsx` owns quotation creation UI.
- Nova chat: `supabase/functions/assistant-chat/index.ts` remains the deployed request entrypoint; pure conversation parsing and proposal validation/summary normalization live in `supabase/functions/_shared/assistant-conversation-parsers.mjs` and `assistant-action-validation.mjs`. Context authorization checks remain in the orchestrator and writes remain behind `assistant-confirm`.
- Current active large orchestrators: `src/pages/Home.jsx` (~59 KB), `src/components/dashboard/SalesTab.jsx` (~35 KB), `supabase/functions/assistant-chat/index.ts` (~146 KB), and `supabase/functions/assistant-confirm/index.ts` (~81 KB). Continue extracting only cohesive responsibilities with focused tests.
- `src/components/global/GlobalPart4Panel.jsx`, `GlobalInvoicesPanel.jsx`, and `GlobalEnterprisePanel.jsx` are legacy standalone GlobalApp surfaces, not targets for new Main Workspace feature work. Their size is not a reason to refactor them before the legacy deployment/route audit.
- Legacy-only Global Workspace UI panels under `src/components/global/Global*Panel.jsx` are not the active unified dashboard implementation. See RETIRED-LEGACY.md before touching them.

## Main Workspace tax gateway

TaxLookup in src/components/workspace/ calls supabase/functions/tax-api-integration/. The invoice and quotation consumers share _shared/tax/api-tax-source-router.mjs. Run `npm run test:tax-vault` on Node 24 and follow the [release gate](../TAX-VAULT-GO-LIVE.md).
