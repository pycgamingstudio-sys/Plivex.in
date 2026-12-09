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

- **Status:** **Implementation slice added; verification pending. Phase remains in progress.**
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
- `npm run test:assistant` now includes the new test file.

### Verification and release boundary

- The first PR CI attempt caught that this change updated the deployed root entrypoint without updating its required sibling source parity snapshot. The snapshot was synchronized to the same entrypoint (only shared-import paths are normalized), and byte parity was rechecked successfully after path normalization.
- **Verified code head:** `79e3dd72b47ad6ea60f420e7bff76a7e879e0f7c`.
- **Latest verification:** all five workflows passed on that head — CI run `48326233129`, Global Foundation CI `48326233112`, migration validation `48326233465`, CodeQL `48326233087`, and Cloudflare PR preview `48326233096`.
- **Tests/checks passed:** `npm run test:global` (including the assistant-chat source parity regression), `npm run test:assistant` (including the new memory ranking and recall tests), lint, TypeScript checks, app and unified builds, Deno type-check of Edge Functions, migration validation, disposable Global PostgreSQL replay/rollback, and desktop/mobile browser smoke tests.
- **Live RLS-backed recall:** not yet exercised with a disposable staging account; CI does not prove real Supabase data retrieval.
- **Current PR head:** this log update is documentation-only; PR #397 remains open and unmerged. No production deployment.
- **Live Supabase RPC recall:** not yet verified with a disposable staging account. CI alone cannot prove real RLS-backed recall.
- **Database:** no migration or schema change.
- **Production:** no data changes, secrets, provider activation or deployment.
- **Merge:** not yet merged. Review and passing checks are required before a merge decision.

### Remaining Phase 2 work

- Verify the current slice and fix all failures.
- Improve memory relevance ranking without hiding user-saved facts.
- Complete memory scope/edit/lifecycle controls where the current UI is incomplete.
- Design private document ingestion, multilingual hybrid retrieval and source citations.
- Build a recall/knowledge evaluation corpus before considering embeddings or graph storage.
- Keep automatic extraction off until explicit opt-in, review/edit/delete controls, retention and deduplication rules are tested.
