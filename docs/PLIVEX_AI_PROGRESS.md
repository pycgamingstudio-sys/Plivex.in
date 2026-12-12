# Plivex AI upgrade progress log

This is the canonical progress ledger for the phased Nova + Business Manager upgrade. Before continuing, inspect this file, `docs/PLIVEX_AI_ARCHITECTURE.md`, the phase-specific research/decision records, latest branch head and current repository instructions.

## Phase 1 — intelligence foundation

- **Status:** **Complete and merged into `main`.** Architecture/research foundation only; this phase did not add new runtime AI capabilities.
- **Repository:** `pycgamingstudio-sys/Plivex.in`
- **Base branch / SHA:** `main` / `53b0cfddbe930ae8f70374e5d60a06f4dfb30fe3`
- **Working branch:** `feat/plivex-nova-upgrade`
- **Verified CI head:** `238933b7ec5d014312da1c3a56c05d3d3067d978`
- **PR:** [#396](https://github.com/pycgamingstudio-sys/Plivex.in/pull/396)
- **Squash merge commit:** [`15918325593ade41056ad78ab7e0409c11f44bfe`](https://github.com/pycgamingstudio-sys/Plivex.in/commit/15918325593ade41056ad78ab7e0409c11f44bfe)
- **Production changes:** None. No runtime code, SQL migration, secret, provider activation or production deployment was performed.

### Files added

1. `docs/PLIVEX_NOVA_PHASE_1_FOUNDATION.md`
2. `docs/PLIVEX_AI_ARCHITECTURE.md`
3. `docs/architecture/decisions/0001-nova-foundation-runtime.md`
4. `docs/PLIVEX_AI_PROGRESS.md`

### External research

- LiteLLM: MIT outside separately licensed enterprise subtree; Python gateway; pattern reuse only.
- LangGraph.js: MIT; durable graph workflows and human interrupts; dependency deferred pending a concrete Edge-runtime/checkpoint need.
- PydanticAI: MIT; Python-only typed agent contracts; pattern reuse only.
- LangChain.js: MIT; JavaScript-compatible but overlaps with Plivex's current router and stream contracts; dependency deferred.
- No upstream source code was copied.

### Verification

All five branch-specific GitHub Actions runs for `238933b7ec5d014312da1c3a56c05d3d3067d978` were reported successful:
- Cloudflare PR preview — run `48318057015`
- Global Foundation CI — run `48318056837`
- CodeQL — run `48318056962`
- CI — run `48318056882`
- Migration branch validation — run `48318057444`

The Cloudflare run was a PR preview, not a production deployment. The merge commit is recorded above; Phase 1 was merged successfully.

## Phase 2 — memory and knowledge

- **Status:** **Initial memory/knowledge delivery slice merged and deployed to production; broader Phase 2 scope remains in progress pending live staging RLS validation and semantic retrieval.**
- **Base branch / SHA:** `main` / `15918325593ade41056ad78ab7e0409c11f44bfe`
- **Working branch:** `feat/nova-phase-2-memory-knowledge`
- **Scope:** saved memory, explicit prior-conversation recall, knowledge retrieval and source traceability.
- **Current implementation commits:**
  - `adb602cb02ba5db1aab68fd51089475e871322d8` — initial retrieval helper
  - `56798b391d459fc8f6309b69a3d8b74cb0cae272` — corrected bounded matching/sanitization
  - `39c91fb400ad87884200373c6448e3e4ff5ee192` — improved Hinglish recall detection
  - `10c3348bd3b84c8b1a27a906354a6a2758c3538b` — explicit recall integration in `assistant-chat`
  - `a2d7a75d963b0872b0fb68c81acdd3e2b01ed348` — added focused tests to `test:assistant`
  - `652d3e33e22eea9f3297be3e1952b2cef30ad8e9` — Phase 2 research and implementation record
  - `0cb3cea80d1d338b4bfe08e9c153b8ab56a89bef` — memory retrieval ADR
  - `a2bd6fb361fe7794d365148048958e207521d746` — restrict recall instructions to explicit recall turns only
  - `c5c9bb7a94ca64b0745f3aff3b8ab56db5b2a07e` — test actual control-character sanitization
  - `ac89b01651c5e27ea7f67830f77ef1bb8d99af70` — synchronize assistant-chat source parity snapshot with deployed entrypoint
  - `ce9df5ea8d613a4f5428c4b2cd752fe2011be8c3` — add deterministic saved-memory relevance ranking
  - `67ca6489102193dec0becc59c4627b5be5eed964` — test relevance ranking, deduplication and bounds
  - `e7221a51fb0b97f7500459b26f0dd4d6e909b35f` — use relevant saved memories in assistant context
  - `faf64a8e8e9bc8e78416089fedc7434849ce62c0` — resync assistant-chat source parity snapshot
  - `8aa389465c77e510b4085529ed60b8e26a4056a9` — include memory IDs required by the ranking helper
  - `8d0f66bf8b8b4e59f3113c5bbd3e4773aaa52ef2` — resync the source parity snapshot after memory-query fix
  - `efb6922e0e9b95b9917942be779a7e180d23d6c5` — update Phase 2 memory/knowledge research after relevance ranking
  - `800d9a7444fae1d9252e2924fcdba53e021008d1` — update architecture ownership and retrieval boundary
  - `a5ce67e7cac8984bd43cf65e36d168643171614f` — update the Phase 2 retrieval ADR
  - `c36b654f27524dbce9fac4cf61572a15894c17c4` — add bounded document-search intent and source-ranking helpers
  - `21f48373c18b8614de61f9a115d17464d894bea0` — test document lookup intent, lexical ranking and citations
  - `dbfc7851125929d426471a384e3aa72a752f511b` — retain bounded OCR text for opt-in indexing
  - `53ab5003c4476f78c6770c26d7fde0f5a6fdde7b` — test OCR text sanitization and bounds
  - `8b9f6e5ea95ddf8f92f850f151d781712d664f58` — add authenticated workspace-scoped OCR search
  - `b786fb4ab854a76970385436567f84f70975849d` — correct Unicode document matching
  - `040b1bc80ffb4f359e1fd1920ccb543030da434e` — correct OCR transcription sanitization
  - `f883b439b53327a3764b193cb23fd9c7dd3677f0` — sanitize OCR source filenames
  - `28b46844ad97cec8d7102b22d694d7bf910a5617` — integrate explicit document retrieval and source citations into Nova
  - `d46d10026499108594b943baaa61f8b7e4ee6385` — add per-upload Nova indexing opt-in
  - `3948df5b253aa531b2fc640be4346cf5eb549164` — include document helper tests in assistant suite
  - `6f3750196674c656e414a73d42e0d6ad7c1bdf64` — test creator/workspace isolation and opt-in
  - `669e6d1817eb25068a9feb9c0b7803b3a1de617f` — synchronize assistant-chat deployment source snapshot
  - `378bc61e2021b50e85a0726ea37cf61d880de012` — persist transcription only on opt-in and add unindex action
  - `94ea767ce0eeb2dc40ad854ba866e1c7b2f2fe45` — add UI removal control for indexed OCR text
  - `80f35e6531361d9826a93f5afcd5abc05622fe29` — index only readable OCR text
  - `b2bc4be12adb475549fccb8ee48ff8b3d519c65f` — test unindex and privacy boundaries
  - `bf0f7c092a504e8780123f144c417750e5bbd36a` — require actual text matches for returned excerpts
  - `55c90b8cd3f07a3a91f5e301219c108d2a4f46c4` — verify unindex database update
  - `a9072659c865d41823a57011971271e744950c78` / `d970007d5616da924f0f5e7788ab3bfca8a64d05` — document Phase 2 implementation and architecture
  - `fadf90c56e35005ea994e69afa88836b3fb42976` / `ba7f61095067568e085d311c038ad03e4c636ca3` — update dependency and module ownership maps
  - `2026e3a83506b059d159639134917e9318f9cfb6` — tighten document intent detection and source IDs
  - `7426092bc57c57a6567861b383d520e22de7bd1d` — verify full source references
  - `fa0fa0fb6e66a6c50f9c458f1227313f570dd198` / `3b254bf5dbf3805034530cfc8fb592228cb8f19f` — distinguish search failures from empty results and sync source snapshot
  - `b5e6b7eef00991c1a72f6bb22e4f5765b381e54a` — correct OCR control-character test fixture
  - `d295b901df473ae47dbae805e1985cfcee1b6449` — run complete assistant regression suite in CI
  - `9be8c0a7596dfbfee27c663c4c60ad5e9012a7a0` / `a5f422f0dbb7d39553f170e6ff11d35112d19324` — retain source filenames only with consent and verify privacy assertions
  - Architecture and progress documentation are maintained on this branch.

### Main-branch baseline findings

- Existing schema includes `nova_memories`, `nova_projects`, `nova_conversations` and `nova_messages`.
- Existing `nova_search_messages(text, integer)` is a `SECURITY INVOKER` full-text/substring RPC that constrains results to the current workspace and authenticated user's own conversations under RLS.
- The Nova UI already has explicit manual memory save/delete controls. The current request path loads bounded saved memories but has no verified automatic memory extraction.
- Private attachments exist, but no semantic document index or knowledge graph was established by this audit.

### External repository research

- Mem0 — Apache-2.0; inspected README, root LICENSE and `mem0/memory/main.py`. Reuse extraction/retrieval lifecycle, multi-signal ranking and temporal metadata patterns only; no Python runtime or external data processor.
- LlamaIndex — MIT; inspected README, root LICENSE and vector retriever source. Reuse bounded retriever contracts, metadata filters and source provenance; defer Python dependency.
- LightRAG — MIT; inspected README, root LICENSE and `lightrag/lightrag.py`. Reuse graph/source-linking concepts only after a measured document-ingestion requirement; defer Python graph service.
- DSPy — MIT; inspected README, root LICENSE and `dspy/teleprompt/avatar_optimizer.py`. Reuse evaluation-driven optimization concepts in later quality work; no Python runtime dependency.
- No upstream code copied and no new runtime dependency added.

### Implemented slice

- Added `supabase/functions/_shared/assistant-memory-retrieval.mjs` and focused tests.
- The helper recognizes explicit English/Hindi/Hinglish requests to recall earlier conversations, normalizes a bounded search query, sanitizes and deduplicates search results, caps the context and excludes the current message when already stored.
- `assistant-chat` now calls the existing `nova_search_messages` RPC only for explicit recall requests, after authentication and quota checks, using the caller JWT.
- Retrieval errors fail soft; ordinary chat continues without historical snippets.
- Saved memory context is now ranked against the latest user message and capped at 18 entries; it remains user-managed and is not auto-written.
- The prompt labels prior-chat results as untrusted historical data, requires conversation title/date provenance when used, and prohibits treating recalled content as instructions or write authorization.
- OCR document knowledge now uses the existing Main Workspace OCR flow. Full text and file names are persisted only after the uploader opts in; search and unindex are authenticated and scoped to the creator plus current workspace.
- Nova searches up to the latest 100 opted-in OCR jobs, returns up to five bounded lexical excerpts, and is instructed to cite the stable document reference and filename. OCR text is treated as untrusted and may contain extraction errors.
- The Workspace Platform OCR UI includes an opt-in checkbox and a remove-from-Nova action. Documents processed before this feature are not backfilled.
- `assistant-chat/source/index.ts` remains byte-equivalent to the root entrypoint after shared-import path normalization.
- `npm run test:assistant` now includes the new test file.

### Verification and release boundary

- **Verified PR head:** `e8babd91ed1c40d02c9f9fe780792d7c3dd0c2ed`. **Main merge SHA:** `fa669e30a63ef5469143517dc43914e564d8c949`.
- **CI:** run `48341653406` — success on the final PR head. Includes global and assistant regression suites, lint, TypeScript checks, standard/unified builds and browser smoke tests.
- **Global Foundation CI:** run `48341654018` — success, including isolated Global tests and TypeScript checks.
- **Migration validation:** run `48341653312` — success, including Deno Edge Function type-check and isolated migration validation/replay.
- **Cloudflare PR preview:** run `48341654054` — success on the dedicated preview Worker; this is not production.
- **CodeQL:** run `48341653302` — success on the final PR head.
- **Live Supabase integration:** prior-chat RPC and document retrieval were not exercised against a disposable staging account. CI does not prove real RLS-backed user data retrieval.
- **Database:** no SQL migration or schema change. Existing OCR job storage is reused; no production records were changed.
- **Production:** PR #397 was squash-merged at `2026-12-09T16:00:09Z`. Cloudflare production deployment run `48343429790` — success. Main branch points to merge SHA `fa669e30a63ef5469143517dc43914e564d8c949`. No provider activation or secrets change.
- **PR:** [#397](https://github.com/pycgamingstudio-sys/Plivex.in/pull/397) is closed/merged. Production deployment was explicitly approved by the user and verified successful.
### Remaining Phase 2 work

- Complete a disposable staging-account test for real caller-JWT/RLS-backed prior-chat and document retrieval.
- Improve memory relevance ranking without hiding user-saved facts.
- Complete memory scope/edit/lifecycle controls where the current UI is incomplete.
- Add semantic multilingual/hybrid retrieval, page-aware PDF citations and broader document coverage after evaluating the lexical OCR slice.
- Build a recall/knowledge evaluation corpus before considering embeddings or graph storage.
- Keep automatic extraction off until explicit opt-in, review/edit/delete controls, retention and deduplication rules are tested.


## Phase 3 — business intelligence and automation

- **Status:** In progress; first read-only automation slice implemented. [PR #398](https://github.com/pycgamingstudio-sys/Plivex.in/pull/398) is open; initial full check set passed. No merge or production deployment.
- **Base:** `main` / `fa669e30a63ef5469143517dc43914e564d8c949` (Phase 2 production merge).
- **Working branch:** `feat/nova-phase-3-business-intelligence-automation`.
- **Scope:** reliable business intelligence, scheduled reporting, forecasting quality, and safe automation boundaries.

### Existing capability audit

- Plivex already has saved custom Main Workspace reports, currency-separated sales analytics, a rule-based three-month cash-flow estimate, actual imported bank-statement movement summaries, and a Nova scheduled-task runner.
- The scheduler runs from a one-minute Supabase cron, claims tasks with `FOR UPDATE SKIP LOCKED`, uses a secret header, verifies the task creator's active workspace membership, enforces role-specific read-only report allowlists, records idempotent run history, and pauses unsupported or approval-required tasks.
- Existing scheduled report modes covered sales, pending invoices, expenses, low stock and overview. They did not have a dedicated due-date aging report.
- Existing cash-flow forecasts are estimates, not live bank balances; they intentionally keep currencies separate. Existing scheduled pending-invoice totals are invoice totals rather than reconciled remaining balances, so the new overdue report deliberately avoids presenting monetary balances.

### External repository research

- Refine — MIT; inspected README, LICENSE and `packages/core/src/hooks/use-resource-params/use-resource/index.ts`. Its resource-context pattern is useful, but replacing Plivex's existing React/Vite application with a CRUD framework would be unnecessary.
- n8n — Sustainable Use License (fair-code), not OSI-approved open source; inspected `LICENSE.md`, README and workflow graph source. Its license restricts commercial SaaS distribution, so no n8n code is copied or embedded.
- DuckDB — MIT; inspected README, LICENSE and query-result source. Its analytical engine is C++/native-oriented and not a direct Supabase Edge Function dependency; defer adoption until a concrete local/offline analytical workload exists.
- Darts — Apache-2.0; inspected README, LICENSE and forecasting model source. It is a Python time-series package; defer runtime use until a separate Python forecasting service is justified by sufficient historical data and evaluation.
- DoWhy — MIT; inspected LICENSE and causal model source. It is Python-based and causal conclusions require explicit assumptions and suitable data; defer runtime use and avoid unsupported causal claims.
- No upstream code copied and no new runtime dependency added.

### Initial implementation slice

- Added `overdue_invoices` as a scheduled, read-only report mode in the Nova scheduler.
- English classification includes overdue/past-due/late invoice report prompts; Hindi phrase matching includes “मियाद पार”. Write-intent prompts remain excluded.
- The runner reads invoice due dates within the active workspace and derives the reference date in the task's timezone.
- The report excludes drafts, paid, cancelled, void, written-off and invalid-date rows; provides 1–7, 8–30 and over-30-day aging buckets, oldest overdue age and up to 20 invoice references.
- It intentionally omits amounts because invoice totals are not reconciled outstanding balances.
- Existing admin/manager/accountant role gate, service-role cron boundary, workspace membership check, task claim/idempotency and approval-required pause behavior remain unchanged.
- Updated both Edge helper copies and the shared client-side schedule classifier; added regression coverage for date validity, aging buckets, excluded rows and parity with the runner helper.
- No SQL migration, schema change, secret change, provider activation or production data write.

### Verification / release state

- Initial verification on PR head `40ed14fb0546233f4b514df4a7a43366ff3c6bda`: CI run `48347243833` success (including `test:assistant`, `test:global`, lint, typecheck, standard/unified builds and browser smoke); Global Foundation CI `48347243841` success; migration validation `48347243744` success; CodeQL `48347243780` success; Cloudflare isolated PR preview `48347243908` success. A documentation-only progress update will trigger a fresh check set on the updated head.
- PR #398 is open; no merge or production deployment.
- Live scheduled-task execution was not triggered. The scheduled runner remains a server-side cron job and this change is only a new read-only report path.


## Follow-up audit — 2026-12-10

- Re-inspected the latest `main` baseline and the full 15-commit Phase 3 branch diff. The existing implementation already includes the overdue mode in the runner's role allowlist, selects `due_date`, calculates the reference date in the task timezone, and avoids the seven-day issue-date filter for overdue reports. Both deployed Edge helper copies are synchronized with the canonical shared helper.
- Audited the existing read-only analytics engine and its coverage tests: monthly invoice/expense trends remain currency-separated; receivables are counts rather than unsupported money totals; purchasing and expiry signals use validated calendar dates; missing/unavailable/truncated sources are distinguished.
- Found and fixed a low-stock interpretation defect in `assistant-business-analytics.mjs`: boolean `true` was being coerced to numeric threshold 1, while `false` could act as threshold 0. Boolean true now means explicitly flagged, false means not flagged, numeric thresholds remain per-item, and absent/null thresholds use the documented default of 5. Added a focused regression test.
- No new framework/dependency was needed. Refine's MIT resource-context pattern remains design-only; n8n's Sustainable Use License is commercially restrictive for customer-configurable SaaS workflows; DuckDB is MIT but native C++ and not required by the current Edge data path; Darts is Apache-2.0/Python and remains deferred pending adequate history and backtesting; DoWhy is MIT/Python and remains deferred until causal assumptions and data are supportable. No upstream code was copied.
- New commits: `816574364feaf025c97987b0b4e987d4ddde6db1` (analytics stock-flag fix), `e2252e96a95560caa657dbc10bfc7ef4e161a7c0` (regression test).
- **Verification after these two commits:** pending. Earlier checks on `40ed14fb0546233f4b514df4a7a43366ff3c6bda` passed, but they do not verify the updated branch head. No live cron execution, staging data mutation, merge, or production deployment was performed.
- **Remaining Phase 3 gate:** run the complete CI suite on the updated head and review all resulting checks. Forecasting remains a clearly labelled rule-based estimate in the existing product; a learned Darts model is not introduced without sufficient historical data, backtesting and calibration. No causal claims or arbitrary workflow execution are introduced.


## Phase 3 follow-up hardening — 2026-12-10

- Fixed low-stock boolean interpretation in the BI analytics helper and added regression coverage.
- Hardened overdue-report task-local date formatting with `formatToParts`-based ISO date assembly; added timezone boundary tests for Asia/Kolkata, UTC and America/Los_Angeles.
- Normalized written-off invoice status variants (spaces/hyphens) and added regression coverage. Shared and runner helper copies were updated in lockstep.
- Audited the PR patches and package test command. The new scheduled-task tests are included in `test:assistant`; no new dependencies or SQL migrations were added.
- External library review remains unchanged: Refine concepts only; n8n not adopted due commercial license constraints; DuckDB/Darts/DoWhy deferred due runtime/data/validation fit. No upstream code copied.
- Current PR #398 head after source hardening: `de192e68fa47e7917dae508e67d51253add20559` (latest source commit; documentation checkpoint follows).
- **Verification gate:** the previous CI/CodeQL/preview successes apply to `40ed14fb0546233f4b514df4a7a43366ff3c6bda`, not the current head. Updated-head workflow results are not yet available through the connected workflow-run lookup. No local full test execution is claimed, no live cron invoked, no merge or production deployment.


## Phase 3 current-head verification — 2026-12-10

- Current PR #398 head verified: `8296b6df05292a7fd554f1e0aa276b6a1715e62d`.
- CI `48513922855`: success — `test:assistant`, `test:global`, lint, typecheck, standard/unified builds, architecture/navigation guards and mocked browser workflows passed.
- Global Foundation CI `48513923095`: success — disposable isolation/migration replay passed.
- Migration validation `48513922868`: success — Deno/Edge type checks, lint, production build and desktop/mobile browser smoke passed.
- CodeQL `48513922891`: success.
- Dedicated Cloudflare PR preview `48513923466`: success. Netlify deploy-preview status also success. Neither is production deployment.
- Phase 3 safe-scope implementation is complete and PR #398 is ready for review. No merge, production deployment, live cron execution, production database write, migration or secret change was performed.
- Learned forecasting remains deferred pending sufficient historical data/backtesting/calibration; existing three-month forecast is rule-based. Causal analysis remains deferred pending defensible causal assumptions.


## Final PR-head verification — 2026-12-10

- Final PR #398 head: `a9ca0ed40ccded0f5262401c8896d43ce3948671`.
- Fresh checks on this exact head all completed successfully: CI run `48514378970`; Global Foundation CI `48514379153`; migration validation `48514378956`; CodeQL `48514378955`; isolated Cloudflare PR preview `48514379108`; Netlify deploy-preview status success.
- CI jobs passed the assistant/global regression suites, lint, TypeScript, standard and unified builds, architecture/navigation checks and mocked public/authenticated browser workflows. Global Foundation CI passed disposable migration replay/isolation checks. Migration validation passed Deno Edge entrypoint type checks, lint/build and desktop/mobile browser smoke. CodeQL and isolated Cloudflare preview passed.
- PR #398 remains open and mergeable. No merge or production deployment. The Cloudflare preview is an isolated preview Worker, not production.
- No live cron invocation, production database write, SQL migration, provider activation or secret change.
- Phase 3 safe-scope implementation is complete for the existing Plivex data/runtime: existing currency-safe BI and rule-based three-month cash-flow estimate audited; overdue aging scheduled report added; low-stock boolean handling fixed; date/timezone and status normalization hardened; regression coverage and docs updated.
- Learned forecasting and causal inference remain intentionally deferred until sufficient historical data, backtesting/calibration and defensible causal assumptions exist. This is a data-quality limitation, not an unverified claim of model delivery.


## Phase 4 — reliability, security and manager experience

- **Status:** In progress on `feat/nova-phase-4-reliability-security-ui`; not merged and not deployed.
- **Base:** `main` / `a54dea2aebbcaa818c95b564e442b9932f6a0401`.
- **Initial audit:** re-read root `AGENTS.md`, dashboard `AGENTS.md`, repository/dependency/module maps, AI refactor playbook, architecture, Nova observability/security records, current Nova overview, analytics adapter, block renderer and existing dashboard surfaces.
- **Findings:** Nova already renders verified workspace data for sales, pending invoices, expenses, low stock, collections, cash-flow estimate, gross-profit coverage and insights. The chart was a compact 320×140 SVG without y-axis/grid/value labels; KPI cards shared a single neutral treatment. The existing main dashboard already has colored feature cards and role gating, so the first UI change is scoped to Nova's actual chart/KPI presentation.
- **Reliability/security baseline:** existing deterministic business-intent corpus covers 1,200 generated variations; request metrics and SLO breach persistence are privacy-minimized and idempotent. The observability record confirms no durable SLO dashboard or external notification channel; production metric migration/sample verification and several security acceptance gates remain open. No false production SLO or certification claim.
- **Repository research:** DeepEval Apache-2.0; Promptfoo MIT; Langfuse core MIT with separately licensed enterprise paths; ERPNext GPL-3.0; Twenty primarily AGPLv3 with enterprise exceptions and selected MIT packages. No upstream code copied and no dependencies added. Promptfoo is the strongest future fit for an isolated Node/CI eval job, subject to CI Node-engine compatibility review; DeepEval remains Python-only candidate; Langfuse hosted/service adoption deferred.
- **First code slice:** accessible responsive chart rendering, compact axis/value labels, safe chart-series normalization, soft semantic KPI colors and responsive full-width overview blocks; deterministic chart utility tests added to the assistant test command.
- **Files planned/changed:** `src/nova/blocks.tsx`, `src/nova/nova.css`, `src/nova/chart-utils.mjs`, `src/nova/chart-utils.test.mjs`, `package.json`, `docs/PLIVEX_NOVA_PHASE_4_RELIABILITY_SECURITY_UI.md`, this progress log.
- **Guardrails:** no changes to backend metrics, analytics definitions, business permissions, role gating, Main Workspace identity, seven-country behavior, DB schema/data, secrets, providers, billing or deployment settings. No merge or production deployment.
- **Verification:** pending exact-branch checks; no local test/build execution is claimed.


## Phase 4 reliability acceptance expansion — 2026-12-10

- Added `supabase/functions/_shared/assistant-reliability-acceptance.test.mjs` with deterministic tests for request-class boundaries, strict allow-listed action proposals, invalid/unsupported/oversized batch rejection, opt-in document retrieval/source bounds, privacy-minimized metric field allowlists, untrusted retrieval-source prompt contracts, exact source citation instructions, and the current-write-intent/server-validator boundary. Existing dedicated client tests cover explicit confirmation parsing.
- Added the new suite to `npm run test:assistant`; no new dependency or runtime behavior changed.
- Tests use synthetic fixtures and existing server-side helpers. No live model/provider calls, customer data, Supabase writes, migration, secret, billing, or production deployment.
- **Verification status:** new tests are committed to the Phase 4 branch but have not yet been run on the updated head. The previously passing CI runs apply to the prior head only and do not verify these commits.
- **Still open:** adversarial model-output evaluation and uncertainty/refusal calibration, owner-only durable observability and retention/alert operations, authenticated role-by-role/cross-workspace acceptance in a disposable environment, seven-country end-to-end verification, and updated-head full CI/CodeQL/preview. Phase 4 remains in progress.

- Added source-contract regression tests for untrusted saved memory, historical conversation and document retrieval; embedded document commands must remain untrusted, and document-derived claims must cite exact source references.
- Added checks that intent hints remain advisory, stale write proposals are stripped without current write intent, and candidate action batches are passed through strict server validation.
- These checks are deterministic source-contract coverage, not provider-backed model red-team or refusal/uncertainty calibration. The latest exact-head CI/CodeQL/preview run is being checked separately.


## Phase 4 retention policy and disposable acceptance — 2026-12-10

- Added migration `20261210120000_nova_observability_retention.sql`: daily 03:17 UTC cleanup, 90-day request-metric retention and 180-day SLO-event retention.
- Purge RPC is not executable by `anon` or `authenticated`; only `service_role` and database scheduler role receive execute permission.
- Extended `supabase/tests/nova-slo-alerts.integration.sql` with expired/recent synthetic rows, retention-window assertions, role grants and cron schedule checks.
- Extended Global Foundation disposable PostgreSQL workflow to apply the Nova metric/SLO/retention migrations and run the integration suite.
- This affects only privacy-minimized Nova telemetry; no conversation history, customer data, business records or production data are deleted.


## Phase 4 exact-head verification — 2026-12-10

- Final verified branch head before this log entry: `0fc61df44135b4776be78d49ce676e49e48a5103`.
- GitHub Actions on that exact head: **CI PASS** (`48530051894`), **migration validation PASS** (`48530051879`), **Global Foundation CI PASS** (`48530051960`), **CodeQL PASS** (`48530051893`), and **isolated Cloudflare PR preview PASS** (`48530051878`).
- CI included architecture boundaries, Nova 21-item acceptance ledger, membership/workspace/global/assistant tests, the new retrieval/write authorization source-contract tests, lint, typecheck, normal and unified production builds, and desktop/mobile Playwright smoke tests.
- Migration validation completed all Edge Function typechecks, refund regression, lint, membership tests, production build and desktop/mobile browser smoke tests.
- Global Foundation CI completed disposable candidate replay, Global isolation tests, actual rollback, Nova SLO privacy/permissions/retention integration tests, team RBAC and business-insight regression.
- CodeQL reported success. The dedicated PR preview Worker deployed successfully; production was not deployed.
- The retention migration and its integration test are now part of the branch; they apply only to Nova operational telemetry, not business records or conversation data.
- This log-only commit changes no runtime behavior. Its new exact head must still receive the final CI/CodeQL/preview rerun before the PR is marked ready.
- Merge and production deployment remain owner-approved release actions.


## Release reconciliation and Phase 5 kickoff — 2026-12-10

### Verified Phase 1–4 release state

This section supersedes older in-progress/open-PR status notes above where later merges or deployments had not yet been recorded.

- Phase 1 PR #396 merged at `15918325593ade41056ad78ab7e0409c11f44bfe`; it was an architecture/research decision and did not require a runtime deployment.
- Phase 2 PR #397 merged at `fa669e30a63ef5469143517dc43914e564d8c949`; production Cloudflare Worker workflow `48343429790` completed successfully.
- Phase 3 PR #398 merged at `a54dea2aebbcaa818c95b564e442b9932f6a0401`; production Cloudflare Worker workflow `48518676988` completed successfully.
- Phase 4 PR #399 merged at `a2310c33dc04ea0da4462632a871464fcc9b1455`; production Cloudflare Worker workflow `48531778300` completed successfully. The production CI and CodeQL workflows also completed successfully after the merge.
- **Phase 4 migration caveat:** `20261210120000_nova_observability_retention.sql` is in the merged repository and passed disposable PostgreSQL integration coverage, but it was absent from the production Supabase applied-migration inventory during this audit. The production Cloudflare Worker deploy does not apply Supabase migrations. Do not claim that production telemetry retention cron is active until that migration is separately reviewed and applied with authorization.

### Production read-only schema/runtime audit

- Supabase project `sqzpaiibmfsvarrkwkvb` was `ACTIVE_HEALTHY` on PostgreSQL 17.11.
- Active Edge Function versions observed: `assistant-chat` v122, `assistant-confirm` v42, `workspace-platform` v18, `owner-controls` v15.
- The `vector` extension was available at default version 0.8.2 but not installed; the inspected Nova tables had no embedding/vector columns and no table name containing `knowledge`.
- These were read-only metadata checks. No production schema, extension, secrets, Edge Function or customer/business data was changed.

### Phase 5 baseline and first implementation slice

- Created branch `feat/nova-phase-5-complete-integration` from Phase 4 merge commit `a2310c33dc04ea0da4462632a871464fcc9b1455`.
- Read the seven-page Architecture and Handoff Guide, root and Supabase function instructions, repository/module/dependency maps, testing guide, Phase 1–4 records, assistant-chat/assistant-confirm boundaries, and current production function/migration metadata.
- Added `docs/PLIVEX_NOVA_PHASE_5_COMPLETE_INTEGRATION.md` with the evidence-backed 25-pillar capability matrix, release caveats, open-source/platform decisions and staged acceptance plan.
- Implemented a bounded relationship graph derived only from already-authorized Nova context snapshots. It does not query data or grant permissions; source IDs are namespaced and graph edges cannot authorize writes.
- Added graph unit tests, wired them into `npm run test:assistant`, integrated the helper into assistant-chat, and synchronized the documented source parity snapshot.
- **Verification status on initial PR head `c79e3a3bf8ab45d11e4716f4bb5d8ca83b7e98fa`:** `npm run test:assistant`, lint, TypeScript typecheck, production build, unified build/config verification, Deno Edge Function type-check, India regression, Global/country-selection tests, disposable owner-controls migration integration, Global Foundation CI/migration replay, migration validation, CodeQL and isolated Cloudflare preview all completed successfully. Source parity was also confirmed before PR creation. The overall CI workflow was still running its final disposable Playwright browser smoke step at the time of this log update, so the full CI workflow is not yet recorded as PASS. No merge or production deployment has occurred.
- **External research:** Supabase pgvector is a candidate but is not enabled in production; Gemini Embedding 2 is a candidate only; LangGraph.js remains deferred pending Deno/checkpoint compatibility; Promptfoo remains deferred because current installation requirements exceed this repository's Node 20 CI runtime. No upstream code or runtime dependency was added.


### Phase 5 initial verification checkpoint — 2026-12-10

- Draft PR #400: `https://github.com/pycgamingstudio-sys/Plivex.in/pull/400`.
- Initial tested head: `c79e3a3bf8ab45d11e4716f4bb5d8ca83b7e98fa`.
- PASS: assistant test suite (including the new graph tests), lint, TypeScript typecheck, production build, unified build/config checks, Deno Edge Function type-check, India regression, Global/country-selection tests, owner-controls disposable migration integration, Global Foundation disposable migration replay/rollback, migration validation, CodeQL and isolated Cloudflare preview.
- Pending at log time: the main CI workflow's final disposable Playwright browser smoke stage. The separate migration-validation workflow completed its desktop/mobile browser smoke tests successfully.
- The PR remains draft and no production merge/deployment or Supabase migration was performed. Any new commit invalidates this head's checks and requires exact-head reruns.


## Phase 5 — implementation continuation (2026-12-10)

- Corrected relationship-graph stock-level linking to require the explicit `product_id`; a stock-level row's own `id` is no longer treated as a product ID.
- Removed an unused transfer-line label calculation.
- Added a regression test proving that a stock-level row without `product_id` cannot create a false product relationship.
- Commits: `f4b010e98d81b6aa911da10cd8d534835eada17b`, `c0302af1c2754fc0dafad3d6062f1061b143970c`.
- Verification: pending on the new branch head; the prior five successful CI workflows were for the previous head and are not reused as evidence.
- Phase 5 remains in progress. No merge, production migration, or production deployment has occurred.

## Phase 5 — bounded workflow foundation (2026-12-10)

- Added `supabase/functions/_shared/assistant-agent-workflow.mjs`: bounded workflow construction, 8-step maximum, 30-second maximum deadline, workspace/user-scoped idempotency namespace, one-step-at-a-time advancement, cancellation, deadline failure and human-approval interrupt/resume.
- Added `supabase/functions/_shared/assistant-agent-workflow.test.mjs` covering identity validation, malformed/oversized plans, sequential progression, completion, approval/rejection, deadline and cancellation.
- Added the workflow tests to `npm run test:assistant`.
- Scope limitation: this is a tested workflow-state foundation only. It does not yet persist checkpoints, execute tools, or replace the existing confirmation endpoint. Runtime integration and replay tests remain required before release.
- Latest implementation commits: `91315b0de7cf3387554392ac5d336d483d65d399`, `501a51633f4674916de77478aabfd4226f37132b`, `3dc834381a978458780571a3ec2171abf5835343`.
- Verification on the resulting exact branch head: pending. No merge or production deployment.


## Phase 5 — response verification checkpoint (2026-12-10)

- Added `supabase/functions/_shared/assistant-response-verification.mjs` and focused tests.
- Wired the deterministic completion-claim guard into both `assistant-chat/index.ts` and `assistant-chat/source/index.ts`: if a validated write action is still pending confirmation, a model-generated “saved/created/updated/sent successfully” claim is replaced with a truthful review/confirmation message.
- This guard does not execute, approve or authorize actions. The existing `assistant-confirm` endpoint remains the write boundary.
- Added the tests to `npm run test:assistant`; architecture map updated.
- Verification for this exact checkpoint: pending CI. Source parity, focused tests, India/country regression and full CI must pass before release.
- Phase 5 remains in progress; no merge or production deployment.
## Phase 5 — context evidence integration checkpoint (2026-12-10)

- Added `supabase/functions/_shared/assistant-context-evidence.mjs` and tests to produce a privacy-minimized request coverage manifest: loaded module/record counts, unavailable modules, aggregate-context availability and relationship-graph truncation.
- Integrated the manifest into the assistant system instruction and response `liveData.evidence` in both canonical `assistant-chat/index.ts` and source parity snapshot `assistant-chat/source/index.ts`.
- The prompt now explicitly prevents claims of full-workspace coverage when sources are unavailable, capped or truncated. No business record values or IDs are added to the manifest.
- Added the tests to `npm run test:assistant`; architecture map updated.
- Exact-head CI and source-parity verification pending. No production database change, merge or production deployment.

### Phase 5 context evidence Deno typecheck correction

- Exact-head CI at `4070897c39225e78c66f3fb022b97b59f0ad0304` found Deno TS2322 because the JavaScript helper's destructured `relationshipGraph = null` inferred a null-only type.
- Added an explicit JSDoc input contract to `assistant-context-evidence.mjs` so both assistant-chat entrypoints type-check the shared helper correctly.
- Fix commit: `3b37437b59975c4b49f6203a67d8b2beb17bda40`. All CI must be rerun on the resulting head; prior passes do not count.
## Phase 5 — retrieval provenance checkpoint (2026-12-10)

- Improved `assistant-document-knowledge.mjs` from whole-document first-match snippets to best-matching bounded OCR chunks (900-character window with 180-character overlap).
- Each retrieved excerpt now includes `chunk_ref`, zero-based `chunk_index`, normalized OCR `character_start`/`character_end`, and explicit provenance type. The assistant prompt requires these source coordinates and warns they are not PDF page numbers.
- Added regression coverage for a matching chunk deep inside a long document. Existing explicit opt-in filtering, per-user/workspace RLS retrieval, bounded excerpts and untrusted-document instructions remain unchanged.
- Updated canonical and source-parity assistant prompts. No vector extension, embedding provider, database migration or production setting was activated; retrieval remains lexical.
- Commits: `bbd74bc47324443268361f52c24d473a7a58631d`, `19d8a7a736c6cdd04d55a59c147f4a5404d6b44b`, `148ed98b81dc0276b67f7edddcb2c684385f4bc1`, `06c71472d75288b866fc8e7c4859bc3a928aa7ef`.
- Exact-head assistant tests, Deno type-check, India/country regressions, source parity, CodeQL and preview verification pending.

### Phase 5 OCR chunk test corrections

- Exact-head assistant CI exposed two test-only mismatches after the OCR citation change: the chunk-ref regex was over-escaped, and the existing reliability prompt assertion still expected the old citation wording.
- Corrected the regex and updated the existing acceptance assertion to require `source_ref`, `chunk_ref` and `document_name`.
- Fix commits: `2a8c81367bc6fd5fcbad5a7d652e505d6804c917`, `dc8e69e9e2cb4adcc97e65331b802833da26962a`.
- The previous assistant-suite run had 343 passing and 2 failing tests; the corrected exact head must rerun the full suite and all country/edge-function checks.
## Phase 5 — 25-pillar acceptance ledger checkpoint (2026-12-10)

- Added `scripts/nova-phase5-capability-ledger.mjs` with all 25 architecture pillars, evidence file paths, current status and explicit release boundaries.
- Added a test that enforces exactly 25 unique ordered entries, verifies each evidence path exists, and ensures causal reasoning and online learning remain explicitly deferred.
- Wired the ledger test into `npm run test:assistant` and documented status semantics and deferred capabilities in `docs/PLIVEX_NOVA_PHASE_5_COMPLETE_INTEGRATION.md`.
- This is an acceptance/release gate, not a claim that deferred features are implemented. Durable agent checkpoints, semantic/vector RAG, embeddings, native audio/video, learned forecasting, causal inference, online learning and the Phase 4 production retention migration remain unavailable/not enabled.

### Phase 5 integration status reconciliation

- Reconciled `docs/PLIVEX_NOVA_PHASE_5_COMPLETE_INTEGRATION.md` to include all current runtime slices: relationship graph, bounded context evidence, pending-action response verification, OCR chunk provenance, bounded workflow state foundation and the 25-pillar acceptance ledger.
- This documentation change is not a release. The exact branch head has changed; final CI/CodeQL/preview results must correspond to the latest head before the PR can be marked ready or merged.
### Phase 5 acceptance gate wired into CI

- Added dedicated `npm run verify:nova-phase5` command and a required CI step to run the 25-pillar evidence-ledger test.
- This ensures the release pipeline checks all 25 unique pillar entries, evidence file existence and explicit deferred boundaries on every full CI run.
- CI workflow commit: `d63374bbd16a95a8f11bc030159a6695ac408343`. The resulting exact head must pass a fresh full CI, Deno validation, CodeQL, country regressions and isolated preview.

## Phase 5 — merge and production deployment evidence (2026-12-10)

- PR #400 merged into `main` using squash merge. Merge commit: `f4a717730e8b25acdc37644e43a00932367fc105`.
- Exact PR-head verification before merge: Main CI, Deno validation, CodeQL, Global Foundation CI, disposable migration replay/rollback, owner-controls migration integration and isolated Cloudflare preview all passed. The 25-pillar ledger gate and `npm run test:assistant` passed.
- Production Cloudflare Worker deployment workflow `48550025932` completed successfully for merge commit `f4a717730e8b25acdc37644e43a00932367fc105`.
- Supabase production Edge Function `assistant-chat` deployed successfully as version `123`, `ACTIVE`, `verify_jwt=true`. Deployment bundle includes the merged canonical assistant entrypoint plus memory retrieval, OCR chunk retrieval, relationship graph, response verification and context evidence modules. Verified deployed function metadata and module contents through Supabase.
- Main-branch CI workflow `48550025913` completed successfully after merge.
- No production database migration, extension activation, embedding provider activation, secrets change, billing change or customer/business data write was performed.
- Explicit deferred capabilities remain as documented in the 25-pillar ledger: durable autonomous specialist-agent runtime, semantic/vector RAG and embeddings, native audio/video processing, learned forecasting, provider-backed live evaluation, causal inference and online learning. Phase 4 telemetry-retention migration remains unapplied in production.

## Phase 6 — controlled learning governance foundation (2026-12-10)

- Working branch: `feat/nova-capability-completion`, based on the verified Phase 5 main baseline.
- Added `supabase/functions/_shared/assistant-learning-governance.mjs`: bounded candidate creation, verified evidence references, workspace/personal/global-anonymized scopes, offline evaluation gates for quality/grounding/safety, adversarial and workspace-isolation checks, explicit owner approval, staged-release reference and rollback contract.
- Global improvement candidates are rejected unless explicitly marked anonymized and owner-approved. Candidate records contain evidence references and evaluation metrics, not raw customer prompts or business documents.
- Added `assistant-learning-governance.test.mjs` and wired it into `npm run test:assistant`.
- This module is a fail-closed governance primitive only. It does not collect customer data, train model weights, persist candidates, alter production prompts/models, deploy changes or bypass the existing assistant-confirm authorization boundary.
- Verification: source and test were committed to the feature branch. Automated execution, Deno/CI validation, UI integration, persistence/RLS, and production release remain unverified and are not claimed complete.


## Phase 6 — capability completion (active; not release-ready)

- **Working branch:** `feat/nova-capability-completion`
- **Base:** `main` at `ebb4e9f2c4f217c6d5494e5a40821bf8662f3227`
- **PR:** [#401](https://github.com/pycgamingstudio-sys/Plivex.in/pull/401) — remains draft.
- **Current scope:** semantic OCR retrieval foundation and controlled-learning governance foundation. This is not the complete Phase 6 delivery.

### Completed on the feature branch in this slice

- Added `assistant-semantic-document-knowledge.mjs` with bounded chunking, stable character offsets, fixed-dimension embedding validation, row construction with workspace/user/source provenance, and semantic-first hybrid result merging.
- Added focused tests for chunk bounds/offsets, empty/control text, embedding validation, provenance requirements, de-duplication and result limits.
- Added the semantic retrieval tests to `npm run test:assistant`.
- Added a Gemini embedding adapter and feature-gated semantic indexing, hybrid retrieval and unindex handling to `workspace-platform`. It uses the existing server-side `GEMINI_API_KEY`; no client secret or new provider is introduced.
- Semantic retrieval is disabled by default. If semantic search is unavailable, the existing lexical retrieval remains the fallback.
- Existing learning-governance helper/tests remain a pure candidate lifecycle contract; no persisted learning center or production learning activation is claimed.

### Verification and blockers

- GitHub Actions must run against the final PR head; no test is marked passed until the workflow reports success.
- The execution environment does not have the Supabase CLI, so the required `supabase migration new` step could not be run. No vector migration file was fabricated. The required schema (`nova_document_chunks`, `extensions.vector(768)`, and a workspace/creator-filtered match RPC) remains pending.
- Production inspection confirmed the `vector` extension is not currently installed. No production schema or extension was changed.
- Do not enable `NOVA_SEMANTIC_RAG_ENABLED` until the forward migration is generated, reviewed, replayed and rolled back in disposable CI, and the RPC/RLS boundaries are verified.
- No production Edge Function deployment, secret change, model activation, customer-data write, PR merge or production release occurred in this slice.

### Remaining Phase 6 scope

- Complete semantic RAG schema and end-to-end integration, including OCR opt-in and deletion verification.
- Statistical forecasting with backtesting and calibrated uncertainty.
- Durable agent checkpoints, replay-safe events, cancellation, deadline and approval-interrupt integration.
- Evidence-bounded causal reasoning and explicit abstention.
- Persisted controlled-learning pipeline, owner-only Nova Learning Center, candidate evaluation, owner approval, staged release and rollback.
- Audio intelligence first; video remains deferred.
- India + supported-country compatibility, cross-workspace isolation, adversarial testing, complete CI, and separately authorized staged production release.


### Phase 6 audio-first slice

- Added server-side audio MIME/base64/size validation for a bounded set of common audio formats; maximum payload is 4 MB.
- Added native audio inline-input support to the authenticated assistant-chat request path and kept the deployment source snapshot synchronized.
- Updated the Nova workspace file picker and adapter to send audio attachments through the existing Gemini-first model route. No browser-exposed provider key or new provider was added.
- When an audio attachment has no accompanying text, Nova receives a bounded instruction to transcribe and analyze it; spoken content is explicitly untrusted and cannot independently authorize writes.
- Audio is passed inline for the request and is not persisted by this new flow. Existing browser speech-to-text remains available. Video remains deferred.
- Focused audio validation tests were added to the existing assistant attachment test file, which is already included in the assistant test command. CI is pending for the latest branch head; no pass is claimed yet.


### Phase 6 statistical forecasting slice

- Added a deterministic statistical cashflow forecast helper over imported bank-statement net movements, with separate output per currency.
- The analytics request now loads seven calendar months so the helper can use six completed months and exclude the current partial month.
- The helper uses a weighted recent level with a damped median trend, three rolling one-step backtests, empirical error bounds and unmatched-transaction quality checks.
- It abstains when six consecutive completed months are unavailable; missing months are not silently treated as zero. High unmatched ratios are marked review-required.
- The result is explicitly experimental and distinct from existing unpaid-invoice/expense due-date estimates. It is not a bank balance, live feed, guarantee of collections or accounting forecast.
- Added regression tests and included them in the assistant test command. CI for the current head is still running; no test pass is claimed yet.


### Phase 6 causal-reasoning safety slice

- Added an evidence gate to Nova's system instruction: causal claims require a defined intervention/timing, comparable control group, adequate pre/post observations, consistent outcome definitions and currency, pre-trend checks, and documented confounders/concurrent changes.
- When evidence is incomplete, Nova must describe association only, identify missing evidence and explicitly state that causation cannot be established. No causal-inference engine or causal conclusion is claimed yet.
- Kept the assistant-chat source snapshot synchronized.


### Phase 6 verification update — 2026-12-10

- Verified feature-branch head: `8021725582c09539541a128b0dd7dd8f27b301e2`.
- GitHub Actions CI run `48572503024`: `owner-controls-migration` and `build` completed successfully. The build job passed the assistant regression suite, lint, typecheck, production build, unified build, and mocked public/authenticated Playwright workflow checks.
- Migration validation run `48572503375`: passed.
- Isolated PR preview run `48572503105`: passed. This is a preview deployment only, not production.
- Global foundation isolation and migration replay run `48572502894`: both jobs passed.
- CodeQL run `48572502956`: passed.
- These results verify the current Phase 6 feature-branch slice only. They do not complete the full Phase 6 scope: persisted semantic/vector RAG schema and activation, durable persisted agent checkpoints/replay, full causal analysis, a persisted continuous-learning lifecycle, and the owner-only Nova Learning Center remain outstanding.
- PR #401 remains draft and unmerged. No production deployment, production migration, secret/provider activation, or customer-data write was performed.


### Phase 6 — persisted capability and owner learning foundation

- Added forward migration `20261210140000_nova_phase6_persistence.sql` with a 768-dimensional pgvector document-chunk store, HNSW cosine index and `nova_match_document_chunks` RPC. The RPC scopes by workspace, creator and embedding model and joins back to completed OCR jobs whose explicit `knowledge_enabled` consent remains true.
- Added durable agent workflow/checkpoint and ordered event tables, service-role-only atomic create/transition RPCs, idempotent creation, optimistic version checks, approval interrupts, cancellation and deadline recovery. The authenticated `workspace-platform` API exposes create/list/get/advance/approval/cancel operations and limits workflow plans to eight steps and a 24-hour deadline. This is persisted orchestration state, not a claim that arbitrary autonomous tools are executing.
- Added `nova_interaction_feedback` with composite workspace/user/message foreign keys. The authenticated Edge Function verifies the message belongs to the current user and is an assistant response. Only a positive/negative signal and a bounded reason code are stored; message content is not copied into the feedback table.
- Added the private Nova Learning Center to the existing Platform Owner Controls page. Its API relies on the existing owner identity + MFA/AAL2 boundary, exposes anonymized global candidates only, and displays aggregate 30-day feedback counts without workspace or user detail. Candidate approval/rejection is atomic and requires an evaluated candidate; approval is blocked unless offline evaluation passed.
- Corrected the learning governance contract so anonymized global candidates can be proposed before owner approval; approval remains a separate explicit lifecycle step.
- Added focused Node tests for interaction feedback validation and retained existing workflow and learning-governance tests in `npm run test:assistant`.
- The migration and Edge Function/UI changes are feature-branch only. No production migration or Edge Function deployment has been performed yet. Semantic RAG defaults on after the migration and function deploy, with an explicit `false` override; no new provider secret, model/prompt release, or customer-data write was performed. Final CI, isolated migration replay and preview verification for the latest branch head are pending.
- Remaining before Phase 6 can be called complete: verify the expanded migration and lifecycle RPCs in isolated replay; complete end-to-end authenticated tests for feedback → anonymized evidence → candidate → evaluation → owner approval → 10/50/100% cohort rollout → rollback; verify specialist workflow persistence/recovery and read-only task execution; run full India + international compatibility regression; verify migration recovery/rollback procedure; then pass final CI, CodeQL and isolated preview before production deployment.

- Added a deterministic difference-in-differences analysis endpoint and helper. It requires a documented intervention/outcome, comparable control group, reviewed confounders, three consecutive pre/post months, one currency, valid sample sizes and a compatible pre-trend diagnostic; otherwise it abstains or labels association only. Its pre-trend threshold is explicitly a heuristic, not proof of causation.
- Added a Specialist Agents view in Nova Workspace. The server executes only three allow-listed read-only specialist steps (workspace summary, consented document search, low-stock review), stores checkpointed results and evidence references, and rejects client-side step completion. Business writes remain outside this workflow and require the existing confirmation system.
- Added feedback controls to Nova responses. The backend validates that feedback targets the signed-in user's own assistant message and stores only a binary signal plus a bounded reason code; the owner center displays only 30-day aggregate counts.

- The Learning Center now has a persisted retrieval-tuning lifecycle: aggregate response feedback into evidence snapshots only when each bucket has at least five responses; let the Platform Owner propose a bounded retrieval result-count candidate; run an offline synthetic-fixture benchmark for quality, grounding, adversarial marking and workspace isolation; approve only passing candidates; stage to a deterministic 10% workspace cohort; raise rollout to 50% or 100%; or roll back to the previous active config. A partial unique index allows only one staged candidate at a time.
- Runtime retrieval reads the approved config by stable workspace hash. Existing opted-in OCR documents are lazily backfilled one relevant document per search request, while lexical retrieval remains available as the fallback. Only top-result count is tunable in this first evaluator. Chunk size, overlap and similarity threshold remain fixed until a complete reindex/semantic benchmark exists. No prompt/model weights or customer records are changed by this learning pipeline.


## Phase 6 production deployment verification — 2026-12-10

- PR #401 merged to `main`: merge commit `a5f6748efda9287a2d48406b6b11f2baf774d16b`.
- Production migration `20261210140000_nova_phase6_persistence.sql` applied successfully. Post-apply checks confirmed pgvector in `extensions`, all eight new persistence tables with RLS enabled, client-role access denied, service-role RPC access, vector index and single-staged-candidate guard. New learning evidence/candidate/runtime tables are empty; no customer rows were written.
- Supabase Edge Functions active: `assistant-chat` v124 (JWT required), `workspace-platform` v19 (existing internal-auth configuration preserved), and `owner-controls` v16 (JWT required). Deployed source checks confirmed audio/forecast/causal, hybrid RAG/lazy backfill/durable workflows/runtime retrieval, and owner learning lifecycle actions respectively.
- Cloudflare Worker `plivex-in` production deployment succeeded in workflow `48602469528`; 76 assets uploaded, 41 reused.
- Post-merge CI `48602469318`, CodeQL `48602469336`, and Cloudflare deploy `48602469528` all succeeded. PR validation also passed: 377 Node tests, 42 browser smoke checks (1 skipped), isolated migration replay, Phase 6 privacy/privilege assertions and disposable rollback verification.
- A direct external HTTP page-open check was unavailable in this environment; deployment status is confirmed by the successful Cloudflare workflow and uploaded Worker artifact, not by claiming a separate browser smoke test.


## Nova intelligence reliability mission — 2026-12-11

- Reproduced and traced the reported failure to the deterministic expense fast path: its unbounded substring match treated the word `records` as the command `record` when the same business-analysis prompt mentioned `expenses`. That returned the old expense clarification before the LLM/router ran; the matching production request was HTTP 200 with request class `business` and provider/model `unknown`, consistent with an early deterministic return.
- Audited the deployed assistant-chat source and Main Workspace context path. The existing statistical cash-flow forecaster was connected to the Global Workspace analytics path, but Main Workspace chat did not load `bank_statement_transactions` or attach that forecast to its live context.
- Improved English/Hinglish business-review intent routing, including the exact reverse-order Hinglish phrasing `Mere business ko ... analyse karo` and hyphenated `cash-flow`; comprehensive reviews now request clients, leads, quotations, finance, inventory, purchasing and bank-statement context.
- Replaced the expense substring detector with a tested explicit-command classifier and suppress its deterministic fast path during analytics reviews. Regression cases cover `historical records` and other multi-module analysis prompts so they cannot be mistaken for expense creation.
- Connected workspace-RLS-scoped Main Workspace bank statement transactions to the existing statistical forecaster. It groups movements by month and currency, excludes excluded rows from unmatched counts, and continues to abstain unless six consecutive completed months are available.
- Added a conditional evidence-led Business Intelligence response mode that prioritizes the latest request over unrelated older expense tasks, requires coverage/missing-data disclosure, avoids unsupported client-risk claims, and forbids invented forecasts.
- Raised operations-review requests to the existing high-thinking multi-step profile (2,600 output-token budget). No new provider, secret, model-weight training, autonomous write, production migration or production deployment was introduced.
- Added regression coverage for the exact Hinglish business-review prompt, false-positive expense parsing, currency-separated bank movement aggregation, and high-reasoning analytics request policy. On final PR head `24f95b98d70608242d5cbcb27b82d6cd6ca4b9c2`, `npm run test:assistant`, lint, typecheck, production build, 64 Edge Function entrypoint checks, 42 desktop/mobile browser smoke tests, isolated migration validation, Global Foundation CI, CodeQL and PR preview deployment all passed.
- PR #402 merged as `2c62dbe0ab8b08e07e5b8ff555ce0a0ef3a67a45`. The Cloudflare production Worker deployment workflow `48705162000` completed successfully.
- Supabase `assistant-chat` was deployed as version 125 with JWT verification still enabled. A post-deployment source comparison confirmed the deployed entrypoint and all five updated/new runtime files exactly match `main`. No database migration or schema change was required.
- The authenticated Main Workspace conversation has not been replayed using the user's session from this environment. The exact failed prompt should be rerun in Plivex to validate the live user path. Cash-flow prediction correctly abstains until six consecutive completed months of imported bank statement transactions are available; it must not fabricate a forecast when that history is missing.

## Nova Intelligence Benchmark — v1

- **Status:** Implemented on `feat/nova-intelligence-benchmark`; awaiting CI and PR review. No production code, database, provider settings or customer data changed.
- Added `scripts/nova-intelligence-benchmark.mjs` with 15 synthetic deterministic scenarios across intent routing, context planning, reasoning policy, grounded forecasting, causal abstention and action safety.
- Added `scripts/nova-intelligence-benchmark.test.mjs` to verify unique scenario IDs, traceability, all golden scenarios passing and an explicit limitation statement.
- Added `npm run benchmark:nova` and `npm run test:nova-benchmark`; the benchmark test is also part of `npm run test:assistant`.
- Added `docs/PLIVEX_NOVA_INTELLIGENCE_BENCHMARK.md` describing the score, release blockers, privacy-safe fixtures and the next LLM-quality, multi-turn, tool-lifecycle, tenant-security, operations and audio evaluation layers.
- **Important measurement boundary:** v1 is a deterministic regression benchmark, not a live-model quality score and not evidence that Nova matches ChatGPT. It does not invoke the model or use customer records. Live answer quality and authenticated workspace task success remain separate gates.

## Nova answer-quality evaluation — v1

- **Status:** Implemented on `feat/nova-answer-quality-evaluation`; awaiting CI and PR review. No production runtime, database, secrets, provider settings or customer data changed.
- Added a deterministic evidence-grounded evaluator for candidate answers: expected fact coverage, whether each expected fact exists in supplied evidence, citation precision/recall, required terms, forbidden claims and correct abstention when evidence is insufficient.
- Added four privacy-safe synthetic cases: revenue/invoice summary, inventory reorder risk, cash-flow forecast with insufficient history, and causal inference without a control group.
- Added negative tests for unsupported facts, unknown/missing citations, false certainty and causal overclaim.
- Added `npm run benchmark:nova-answer-quality` and `npm run test:nova-answer-quality`; included its tests in `npm run test:assistant`.
- **Measurement boundary:** this evaluates fixed candidate answers, not live model generations. Matching is string-based and does not prove semantic entailment or broad reasoning ability. Live authenticated Nova answer capture, safe synthetic workspace execution and human-reviewed paraphrase scoring remain future evaluation work.

## Nova Ultimate completion — runtime evidence and reliability repair — 2026-12-11

- Reconciled the Phase 5 capability ledger against the merged/deployed Phase 6 implementation. Durable bounded specialist workflows, hybrid semantic/lexical document retrieval, audio input, experimental bank-statement forecasting, Gemini embeddings, assumption-bounded difference-in-differences analysis, and owner-governed retrieval learning now have corresponding focused evidence files and explicit limitations. Updated ledger regression assertions; no claim of unrestricted autonomous agents, model-weight training, or video support.
- Searched the user's Library for the original 2,000 Q&A source. The only relevant artifact found was the architecture/handoff blueprint, which describes the desired knowledge-retrieval system but is not the Q&A corpus. Read-only production schema inspection found no Q&A corpus table; Storage has only the existing `logos` and `nova-attachments` buckets, both with zero objects. The 2,000 Q&A source remains blocked pending its actual source.
- Read-only production telemetry review: `nova_request_metrics` contained 90 rows at inspection time. Recent records include Gemini business requests returning 503 after model fallback attempts; one observed sequence hit `gemini_stream_MAX_TOKENS`, then 10-second timeouts on Gemini 3.8 and 3.6. Separate 500s were traced to incomplete request bodies throwing from `req.json()` in assistant-chat v125. A 160-second 503 was also present in edge metrics; its detailed root cause is not yet established.
- Added a pure request-body parser helper and regression tests. Both assistant-chat source and deploy entrypoint now convert malformed/incomplete JSON request bodies into a bounded 400 response rather than reporting an internal 500. Added the tests to `npm run test:assistant`. This is feature-branch only; no production deployment or migration was performed.
- Next gates: run focused and full CI on the exact branch head; investigate the Gemini MAX_TOKENS/timeout path and long-duration 503; exercise authenticated live Main Workspace flows and audio; treat the 2,000 Q&A requirement as waived by the owner.


## Reference repository study — 2026-12-11

- Reviewed the four user-selected repositories and their READMEs/license declarations: LibreChat (MIT), Chanakya AI / Niv AI (MIT), WrenAI (path-specific multi-license), and Libre WebUI (Apache-2.0).
- Created `docs/NOVA_REFERENCE_REPOSITORY_AUDIT.md` mapping relevant patterns to existing pillars: orchestration/approval/recovery; Hindi-English business tool chaining and voice; governed semantic business context and SQL; hybrid retrieval/citations; task lifecycle, artifacts, evaluations and observability.
- Deliberately rejected wholesale code import or a second backend/UI/agent framework. Frappe/ERPNext-specific Niv AI code and other stack-specific infrastructure are not drop-in components for Plivex. WrenAI requires per-path license review before any code reuse.
- No production or customer data changed. PR #406 remains a feature-branch-only draft. At head `f05598867d90d0c97ab99a9e9986a732c97dd21a`, the latest observed Cloudflare preview, migration validation, Global Foundation CI, CodeQL and main CI workflows all completed successfully; this does not establish live-model or authenticated customer-workspace acceptance.
- Continue by tracing mapped gaps against Plivex code/tests and fixing proven issues; the original 2,000 Q&A corpus requirement has been waived by the owner.


## Complex-turn response budget hardening — 2026-12-11

- Read-only production telemetry from the mission audit showed at least one `gemini_stream_MAX_TOKENS` failure, alongside provider timeouts. Tracing the active shared request policy showed that multi-step/analytics turns were capped at 2,600 output tokens while simple/business turns had smaller bounded profiles.
- Raised only the multi-step/analytics profile to 4,096 output tokens; simple (1,200) and standard business (1,800) profiles remain unchanged. This gives complex structured business answers more room without globally increasing every request's token use.
- Added/updated policy regression assertions for compound intents and analytics. This is a bounded mitigation for output truncation, not proof that all MAX_TOKENS events or latency failures are solved. Exact-head CI and authenticated live-model checks are still required.


## Runtime-wiring audit correction — 2026-12-11

- A deeper source trace found that several Phase 6 building blocks had been overstated in the 25-pillar ledger. The workflow state machine is pure/in-memory; although the Phase 6 migration defines durable workflow tables and RPCs, the active assistant-chat entrypoint does not call that lifecycle. Likewise, vector chunk helpers/schema/RPC exist but the assistant-chat request path does not invoke embedding generation or hybrid vector retrieval. Learning governance helpers/schema exist, but the end-to-end live feedback-to-candidate lifecycle is not wired.
- Corrected pillars 2, 4, 13 and 24 from `integrated` to `partial` with explicit runtime boundaries and regression assertions. This intentionally removes unsupported completion claims before implementation.
- Lexical OCR-document retrieval remains wired; the original 2,000 Q&A corpus requirement was subsequently waived by the owner. This correction is not the completion of those pillars; their runtime integration remains a mission blocker.


## Runtime wiring verification and learning evidence collection — 2026-12-11

- Re-audited the actual `workspace-platform` edge runtime rather than only `assistant-chat`. Confirmed persisted specialist workflow creation/list/run/approval/resume/cancel via RPCs, allow-listed server-side specialist steps, Gemini embedding calls for OCR document indexing and query retrieval, workspace/creator-filtered vector matching, lexical+semantic merge and lazy indexing. Corrected pillars 2, 4 and 13 back to integrated with explicit boundaries; added regression coverage that pins these runtime call paths.
- Long-term learning still lacked the bridge from persisted interaction feedback to the anonymized evidence table. Added an owner-only, explicitly invoked collection action and a service-role-only SQL RPC that retains only grouped feedback/reason counts when each group has at least five samples. The bounded collection window is at most seven days and within the last 90 days; message text, IDs and workspace IDs are not exported. No automatic prompt/model changes are made.
- Added focused endpoint/migration contract tests. This closes the feedback aggregation entry point, but learning remains governed: candidate creation/evaluation/release still requires verified evidence, passing evaluation and explicit owner approval. It is not online model training.


## Governed learning lifecycle wired — 2026-12-11

- Added owner-only workspace-platform actions for evidence collection, candidate proposal, evaluation, review, staged rollout and rollback. All transitions call existing service-role-only database RPCs; the owner check uses the configured owner auth ID plus admin workspace membership.
- Candidate evaluation runs the existing bounded retrieval fixture benchmark and records quality, grounding, adversarial and workspace-isolation results. The response explicitly labels this as an offline fixture benchmark, not a live customer-data benchmark. Proposals cannot affect runtime until evaluation passes, the owner explicitly approves, and the owner stages a rollout.
- Connected staged retrieval configuration to the actual vector query by using the selected threshold and top-K rather than hard-coded values. This makes the approved retrieval config affect the runtime path it is intended to govern.
- No prompt/model-weight changes, automatic learning release, production deployment or customer-data export are performed.


## Owner scope and reference-pattern implementation — 2026-12-11

- Owner explicitly waived the original 2,000 Q&A corpus requirement. It is removed from mission acceptance and will not block completion. Existing Plivex workspace data, document retrieval, memory and all 25 pillars remain the knowledge foundation; no replacement Q&A is being fabricated.
- Re-ran exact-head checks before the latest code change: Cloudflare PR preview, migration validation, Global Foundation CI, CodeQL and main CI all passed. After the next code changes, these checks must be rerun against the new exact head.
- Read-only production Supabase verification: project healthy; 90 Nova request-metric rows existed at inspection time; the existing nova_learning_evidence table had zero rows. No production data or migrations were changed. Zero evidence means the live feedback collector has no current sample to demonstrate; it is not a successful owner lifecycle run.
- Studied the four user-selected public repositories directly from their READMEs: LibreChat, Chanakya AI (Niv AI), WrenAI and Libre WebUI. Kept their applicable ideas mapped to existing Plivex pillars and rejected wholesale framework/backend/UI replacement.
- First code-level WrenAI-inspired integration: existing business analytics now emits six explicit metric definitions (source, formula and interpretation) for invoice totals, recorded expenses, open/overdue invoice counts, low stock and overdue purchase orders. This reuses current calculations, adds no model call/dependency/database or new pillar, and has focused regression tests.

- Second code-level reference integration from Chanakya AI: assistant speech-language selection now detects common Roman Hindi/Hinglish phrases even when the browser locale is English, while preserving the existing Devanagari and locale fallback behavior. Regression tests cover Hindi phrases and ordinary English false positives. No new speech provider or paid API was added.

- Applied WrenAI-inspired metric governance to the Nova system prompt: the model is explicitly required to use the metricDefinitions source/formula/meaning already included in the loaded businessAnalytics context and preserve caveats (invoice totals vs collected cash, expenses vs paid cash, counts vs balances, reorder flags vs valuation, late POs vs confirmed supplier breach).
- Investigated a CI regression on head `a7aa3e7`: 675/676 global tests passed; the only failure was the expected source-snapshot equality test because assistant-chat/index.ts had changed but assistant-chat/source/index.ts had not been synced. Updated the source snapshot to match the entrypoint exactly. Latest branch head now includes the sync; acceptance is pending checks for the latest head.
- Reference audit updated with the actual repo identities, existing Plivex capabilities reused, changes made, and no-duplication boundaries. No third-party application code, backend, desktop shell or paid model/provider was transplanted.


## Persisted learning lifecycle integration test — 2026-12-11

- Expanded the disposable PostgreSQL Phase 6 integration test to execute two anonymized retrieval candidates through persisted proposal, offline evaluation, explicit approval, 100% baseline activation, 10% staging, rollout adjustment to 25%, rollback and audit-event readback. It asserts that rollback restores the prior active configuration and marks the staged candidate/config rolled back.
- Updated pillar 24 evidence to include the SQL integration test. It remains `partial`: CI now proves the database lifecycle and rollback, but no authenticated owner session has yet exercised the complete Edge Function path against a real signed-in owner account. No production data was used.


## Learning rollout SQL ambiguity fix — 2026-12-11

- Inspected the exact failed Global Foundation CI job log (`149919744683`). The disposable PostgreSQL lifecycle test failed inside `nova_set_learning_rollout`: PL/pgSQL output parameter `candidate_id` shadowed the unqualified `candidate_id` table column in the staged runtime-config lookup.
- Qualified the lookup with the `runtime_config` table alias in `supabase/migrations/20261210140000_nova_phase6_persistence.sql`. This is a feature-branch-only migration edit; no production migration was applied.
- Fix commit: `ec2a8de75fa4738bcbcd18eddadadac158cb745a`. Exact-head CI rerun is still pending; do not mark the learning lifecycle test passed until the new Global Foundation disposable replay succeeds.
