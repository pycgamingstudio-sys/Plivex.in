# Plivex Nova Phase 4 — Reliability, Security and Manager Experience

**Status:** In progress on `feat/nova-phase-4-reliability-security-ui`; no merge or production deployment.
**Base:** `main` / `a54dea2aebbcaa818c95b564e442b9932f6a0401`
**Scope:** evidence-backed AI quality evaluation, privacy-safe observability, security boundary verification, and a focused Business Manager / Nova overview UI improvement.

## Baseline audit

- Main was rechecked at the base SHA above. The active product remains the React + Vite app backed by Supabase Edge Functions and the authenticated Main Workspace.
- Nova's current manager landing page already receives its overview from workspace-scoped backend queries. Its existing blocks include a briefing, four KPI cards, currency-separated collection/sales data, an invoice-sales trend chart, cash-flow outlook, gross-profit estimate and limited insights. Do not fabricate values or fill missing metrics with placeholders that look real.
- The chart component previously rendered a small 320×140 SVG with no y-axis, grid, value labels, responsive scale context or accessible per-point summary. KPI cards shared one neutral surface, so the four core metrics had weak visual differentiation.
- The main dashboard already has colored feature cards and role/feature gating. This phase's first visual slice targets Nova's actual overview chart/KPI components rather than replacing the broader dashboard or changing its routes, permissions, data sources or card visibility.
- Existing analytics keep currencies separate and label forecast/gross-profit coverage limitations. Preserve those semantics.

## Evaluation and observability baseline

- Existing deterministic acceptance coverage includes a generated 1,200-variation business-intent corpus in `assistant-scenario-evaluation.test.mjs`.
- Existing request metrics record request class, provider/model labels, status, duration and TTFT only; prompt text, response text, workspace IDs and customer payloads are excluded.
- Existing SLO breach events are persisted idempotently and contain only bounded routing/timing metadata.
- The repository now includes a private Owner Controls → Nova AI Monitoring panel backed by a service-role-only aggregate RPC (migration `20261207120000_owner_controls_nova_monitoring.sql`). It reports 24-hour latency/errors/SLO events, scheduled-task health and seven-day provider/model breakdowns without exposing prompts or customer payloads. Production migration application and a representative sample window remain unverified; external notification delivery and retention policy are not implemented. Do not claim production SLOs or show a misleading green status.
- `docs/NOVA-SECURITY-VERIFICATION.md` is a dated read-only snapshot, not a blanket security certification. It explicitly leaves authenticated cross-workspace browser tests, role-by-role business-action tests, durable metric retention/alert delivery and isolated restore drills open.

## Open-source review

| Project | Verified license / runtime | Plivex decision |
| --- | --- | --- |
| DeepEval | Apache-2.0; Python evaluation framework | Candidate for isolated offline/CI evaluation only if a Python runtime is justified; no production service or dependency added in this slice. |
| Promptfoo | MIT; Node/TypeScript CLI and CI-oriented eval/red-team tooling | Best-fit candidate for a later isolated eval job; verify the repository's supported Node engine against CI before adoption. |
| Langfuse | MIT core; `ee/` and listed enterprise paths use a separate Enterprise License; self-hosted observability platform | Use core concepts only; no hosted dependency, data export or enterprise source reuse. |
| ERPNext | GPL-3.0; Frappe/Python ERP | Visual/product patterns may inform independent design; do not copy or embed source into Plivex. |
| Twenty | AGPLv3 for most of the repo, with marked enterprise files under commercial terms and selected MIT packages | Do not copy application source; any UI inspiration must be independently implemented and package/file licenses checked. |

No upstream source was copied. No runtime dependency, provider, hosted service, credential or production configuration was added or activated.

## First implementation slice

- Improve Nova chart readability with responsive SVG geometry, y-axis ticks, grid lines, compact value labels, point-level accessible descriptions and safe handling of malformed/oversized chart series.
- Give the existing four KPI cards distinct soft brand-aligned semantic tints (violet, amber, rose and teal) while preserving a light premium surface and readable text.
- Keep charts/tables/briefings/insights full-width within the overview layout and use four KPI columns only at wide desktop sizes; retain a two-column mobile layout.
- Add deterministic Node tests for chart-series bounds, invalid values, label formatting and compact values.
- No business metric definitions, backend query, permission, workspace routing, country logic, write action, database schema, provider, secret or deployment configuration is changed.

## Remaining Phase 4 gates

1. Add adversarial and golden-set AI evaluations for intent, retrieval grounding, tool proposal validation, confirmation boundaries, multilingual behavior and refusal/uncertainty calibration.
2. Review privacy-safe metric collection, retention, failure handling and owner-only reporting. Do not expose service-role-only telemetry directly to browser clients.
3. Complete role/workspace security tests in a disposable environment; no production data mutation or migration without separate approval.
4. Improve operational error visibility and recovery without weakening server-side authorization or making model output authoritative.
5. Verify all seven supported country experiences and mobile/desktop behavior; run focused tests, assistant/global suites, lint, typecheck, build, CodeQL and isolated preview.
6. Open a reviewable PR only after exact-head checks pass. Merge and production release remain separate owner-approved steps.


## Reliability acceptance test expansion

- Added `supabase/functions/_shared/assistant-reliability-acceptance.test.mjs` and included it in `npm run test:assistant`.
- The suite exercises existing production helpers and source contracts (without replacing them): request-class escalation, allow-listed and schema-validated write proposals, rejection of unsupported/invalid/oversized action batches, opt-in-only document retrieval with bounded source excerpts, privacy-minimized metric fields, untrusted-memory/history/document instructions, exact document-source citation requirements, and the current-write-intent/server-validator boundary. Explicit confirmation parsing remains covered by the existing dedicated client-side test suite.
- The tests use deterministic synthetic fixtures only; no customer data, provider calls, live Supabase writes or production actions.
- This is additional acceptance coverage, not proof of model-level hallucination/refusal calibration, live cross-workspace isolation, production metric sampling, alert delivery or backup restoration. Those remain separate gates.

## Additional adversarial source-contract coverage

- Added source-level regression checks that retrieved saved memory, prior conversation snippets and opted-in document excerpts remain explicitly untrusted evidence, with embedded document commands ignored.
- Added source-level checks that deterministic intent hints are advisory only, stale model-proposed writes are removed without current write intent, and every proposed action batch is passed through the server validator.
- Existing dedicated confirmation tests continue to cover affirmative, negative and ambiguous English/Hinglish replies. The new Edge Function acceptance suite intentionally does not import browser application modules.
- These deterministic tests protect critical prompt and authorization contracts; they do not simulate or certify live model behavior. Model-provider red-team runs still require an isolated provider-backed evaluation environment.

## Bounded telemetry retention implementation

- Added `supabase/migrations/20261210120000_nova_observability_retention.sql`.
- Daily `pg_cron` cleanup retains privacy-minimized request metrics for 90 days and SLO breach events for 180 days.
- The cleanup RPC is revoked from browser roles and granted only to service_role and the database scheduler role.
- Extended `supabase/tests/nova-slo-alerts.integration.sql` to verify least-privilege execution, scheduled job presence, deletion of expired rows, and preservation of in-window rows.
- Extended Global Foundation disposable PostgreSQL replay to apply the metrics, SLO and retention migrations before the integration test. No production DB or live data is touched.


## Exact-head verification record

- The implementation commit `0fc61df44135b4776be78d49ce676e49e48a5103` passed CI, migration validation, Global Foundation CI, CodeQL and isolated Cloudflare PR preview.
- CI passed Nova/assistant/global/workspace/membership tests, lint, typecheck, normal/unified builds and desktop/mobile Playwright smoke tests.
- Global Foundation CI passed disposable migration replay and rollback plus Nova SLO privacy/permissions/retention integration tests.
- The final progress-log-only commit requires its own exact-head rerun; do not transfer the prior PASS state to a later commit without rechecking.
