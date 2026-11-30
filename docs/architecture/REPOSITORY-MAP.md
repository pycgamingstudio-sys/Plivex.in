# Plivex repository map

**Snapshot:** main baseline `94a7e34ab402e38adc9d031ccc5fc64304f27f8f` plus the invoice modularization in this PR, inspected 2026-11-30. Counts are a point-in-time Git tree inventory, not a quality score.

## Inventory
| Measure | Count |
| --- | ---: |
| Git tree entries | 1,032 |
| Files | 919 |
| Directories | 113 |
| Files under src/ | 366 |
| Files under supabase/functions/ | 227 |
| Edge Function index.ts entrypoints | 54 |
| SQL files under supabase/migrations/ | 132 |
| Test-named files (path/name heuristic) | 218 |

“Test-named” is a path/filename count, not proof that all tests execute or pass.

## Current frontend layout
| Path | Responsibility / guidance |
| --- | --- |
| src/App.jsx, src/main.jsx | Application bootstrap, route composition and providers. |
| src/api/ | Backend transport and authentication adapters; preserve compatibility facade. |
| src/pages/ | Route-level screens and page composition. |
| src/components/ | Shared and feature UI. Subfolders include dashboard/, global/, invoice/, team/, ui/ and workspace/. |
| src/lib/ | Shared application services, auth context, query client, workspace helpers, integrations and UI utilities. |
| src/global/core/ | Country/edition selection and shared core rules. |
| src/global/countries/ | Country registry, capabilities and country experience. |
| src/global/money/, src/global/localization/ | Currency precision, formatting and localization. |
| src/global/tax/ | Active multi-country tax, invoice and registration rules. |
| src/global/analytics/, banking/, billing/, invoices/ | Shared business capability modules. |
| src/global/tests/ | Tests for shared multi-country, workspace, tax and business behavior. |

**Important:** src/global/ is an active code namespace. It is not synonymous with the retired standalone Global Workspace product concept. Do not rename or retire this directory wholesale.

## Current Supabase layout
| Path | Responsibility / guidance |
| --- | --- |
| supabase/functions/<name>/index.ts | Deployed Edge Function entrypoints. Confirm deployment references before moving or renaming. |
| supabase/functions/_shared/ | Shared server-side modules and tests. |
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
