<div align="center">
  <img src="https://plivex.in/favicon.ico" width="76" height="76" alt="Plivex logo" />
  <h1>Plivex</h1>
  <p><strong>Smart Invoicing &amp; Business OS</strong></p>
  <p>One workspace for sales, finance, inventory and teams — built for growing businesses.</p>
  <p>
    <a href="https://plivex.in"><strong>Visit Plivex</strong></a> ·
    <a href="https://github.com/pycgamingstudio-sys/Plivex.in/issues">Report an issue</a> ·
    <a href="https://github.com/pycgamingstudio-sys/Plivex.in/blob/main/CONTRIBUTING.md">Contribute</a>
  </p>
  <p>
    <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/pycgamingstudio-sys/Plivex.in/ci.yml?branch=main&label=CI" />
    <img alt="CodeQL" src="https://img.shields.io/github/actions/workflow/status/pycgamingstudio-sys/Plivex.in/codeql.yml?branch=main&label=CodeQL" />
    <img alt="License" src="https://img.shields.io/badge/license-proprietary-25324a" />
    <img alt="React" src="https://img.shields.io/badge/React-18-149eca?logo=react&logoColor=white" />
    <img alt="Supabase" src="https://img.shields.io/badge/Supabase-powered-3ecf8e?logo=supabase&logoColor=white" />
  </p>
</div>

---

## The business, connected

Plivex brings everyday business operations into a shared workspace. Create invoices and quotations, manage customers and suppliers, follow stock, coordinate a team and understand business performance without stitching together disconnected tools.

| Sell & serve | Run operations | Stay in control |
| --- | --- | --- |
| GST-aware invoices and quotations | Products, stock and purchasing | Team roles and workspace access |
| Customer records and CRM | Expenses and business reports | Activity and operational visibility |
| Shareable business documents | Multi-country workspace settings | Plivex Nova AI assistant (where enabled) |

## Built for multiple markets

The current product supports workspace-country configuration for **India, United States, United Kingdom, United Arab Emirates, Canada, Australia and Singapore**. Tax behavior and currency must be resolved from the selected workspace context; the application must not assume every workspace is India-based.

## Product principles

- **Workspace-first:** business data and permissions are scoped to the authenticated workspace.
- **Server-trusted:** secrets and privileged operations stay on trusted server infrastructure, not in browser bundles.
- **Incremental architecture:** domain boundaries and contracts evolve without breaking existing customer workflows.
- **Verified changes:** changes should include focused tests, lint/type checks and production-build validation.

## Architecture at a glance

```text
React 18 + Vite
      │
      ├── UI / routes / domain features
      ├── API adapters and query layer
      │
      ▼
Supabase
      ├── Auth       — identity and sessions
      ├── Postgres   — business and workspace data
      ├── RLS        — database authorization boundary
      ├── Edge Functions — trusted business operations
      └── Storage    — managed file assets
      │
      ▼
GitHub Actions → validated builds → Cloudflare Pages deployment
```

The diagram describes the intended product architecture; individual feature paths may still include legacy adapters while migrations are completed. AI-assisted changes must follow [AGENTS.md](AGENTS.md), the [repository map](docs/architecture/REPOSITORY-MAP.md), the [module ownership map](docs/architecture/MODULE-OWNERSHIP.md), and the [workspace lifecycle policy](docs/architecture/WORKSPACE-LIFECYCLE.md). See also the [architecture standard](docs/architecture/ENTERPRISE-ARCHITECTURE-STANDARD.md), [AI refactor playbook](docs/architecture/AI-REFACTOR-PLAYBOOK.md), and [engineering decisions](docs/architecture/decisions/).

## Technology

- React 18, Vite and Tailwind CSS
- Supabase Auth, PostgreSQL, Edge Functions and Storage
- TanStack Query for server-state coordination
- GitHub Actions for CI and CodeQL analysis

## Run locally

**Requirements:** Node.js 20+ and npm.

```bash
git clone https://github.com/pycgamingstudio-sys/Plivex.in.git
cd Plivex.in
npm ci
cp .env.example .env
# Add the public Supabase URL and anon key to .env
npm run dev
```

Never put a Supabase service-role key, payment secret, AI provider key or other privileged credential in a `VITE_*` variable. Configure server-side credentials in the relevant deployment or Supabase secret store.

## Quality checks

```bash
npm run verify:repo-hygiene
node scripts/verify-architecture-boundaries.mjs
npm run test:membership
npm run test:global
npm run test:assistant
npm run lint
npm run typecheck
npm run build
VITE_APP_EDITION=unified npm run build
```

Pull requests run automated checks in GitHub Actions. A passing workflow is evidence for the checks it ran, not a blanket guarantee that every business workflow or production configuration has been audited.

## Engineering and security

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- Review [SECURITY.md](SECURITY.md) for responsible vulnerability reporting.
- Architecture changes should include an ADR using [the decision template](docs/architecture/decisions/0000-template.md).
- Applied database migrations are immutable; add forward migrations instead of rewriting history.

## Project links

- **Live product:** https://plivex.in
- **Repository:** https://github.com/pycgamingstudio-sys/Plivex.in
- **Issues:** https://github.com/pycgamingstudio-sys/Plivex.in/issues
- **Security policy:** [SECURITY.md](SECURITY.md)

<div align="center">
  <sub>Plivex — make every business operation work together.</sub>
</div>
