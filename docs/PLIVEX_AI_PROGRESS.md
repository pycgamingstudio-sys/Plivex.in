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

- **Verified code head:** `a5f422f0dbb7d39553f170e6ff11d35112d19324`.
- **CI:** run `48340636388` — success. Includes `npm run test:global`, `npm run test:assistant`, lint, TypeScript checks, standard/unified builds and public/mocked-auth browser smoke tests.
- **Global Foundation CI:** run `48340636546` — success, including isolated Global tests and TypeScript checks.
- **Migration validation:** run `48340642232` — success, including Deno Edge Function type-check and isolated migration validation/replay.
- **Cloudflare PR preview:** run `48340636428` — success on the dedicated preview Worker; this is not production.
- **CodeQL:** run `48340636603` remained queued/pending at last check; no CodeQL success is claimed.
- **Live Supabase integration:** prior-chat RPC and document retrieval were not exercised against a disposable staging account. CI does not prove real RLS-backed user data retrieval.
- **Database:** no SQL migration or schema change. Existing OCR job storage is reused; no production records were changed.
- **Production:** no production deployment, provider activation or secrets change.
- **PR:** #397 is open and unmerged. Merging to `main` triggers `.github/workflows/deploy-cloudflare.yml`, which automatically deploys the production Worker. Do not merge until the user explicitly approves that production-deployment side effect.
### Remaining Phase 2 work

- Complete a disposable staging-account test for real caller-JWT/RLS-backed prior-chat and document retrieval.
- Improve memory relevance ranking without hiding user-saved facts.
- Complete memory scope/edit/lifecycle controls where the current UI is incomplete.
- Add semantic multilingual/hybrid retrieval, page-aware PDF citations and broader document coverage after evaluating the lexical OCR slice.
- Build a recall/knowledge evaluation corpus before considering embeddings or graph storage.
- Keep automatic extraction off until explicit opt-in, review/edit/delete controls, retention and deduplication rules are tested.
