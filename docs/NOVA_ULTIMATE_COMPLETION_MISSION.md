# PLIVEX NOVA — ULTIMATE BUSINESS INTELLIGENCE COMPLETION

**Mission trigger:** `NOVA-ULTIMATE-START`  
**Repository:** `pycgamingstudio-sys/Plivex.in`  
**Working branch:** `feat/nova-ultimate-completion`  
**Base:** `main` at `b2862ecd327386fcb263ad7c251f64f91bf54f03`  
**Release rule:** no merge or production deployment without explicit owner approval. Existing production behavior and Main Workspace country support must remain intact.

## Mission objective

Complete and evidence-verify Plivex Nova as a multilingual business intelligence and business management assistant by integrating existing capabilities rather than duplicating them. Scope includes all 25 pillars, full Main Workspace business context, real tool lifecycle, controlled learning, audio-first multimodal support, and runtime evaluation.

## Verified baseline at mission start

- PR #401 (Phase 6 capability completion) is closed/merged. Its progress record states that the persistence migration, semantic retrieval foundations, durable bounded specialist workflows, feedback/learning lifecycle, causal-analysis helper, audio input and statistical cash-flow forecast were deployed.
- PR #402 (Nova intelligence reliability) is merged and deployed. It corrected a false expense-command fast path and connected Main Workspace bank-statement movements to the statistical forecaster.
- PR #405 (conversation clarification and interrupted-stream recovery) is merged. Cloudflare production deployment workflow succeeded.
- Existing 25-pillar ledger remains the authoritative capability inventory; its statuses must be updated only with direct implementation and test evidence.
- Existing Nova benchmark v1 is deterministic and does not call the live model. Existing answer-quality evaluator v1 evaluates supplied answer strings and does not measure live Gemini output.
- Repository and Library searches did not locate the original 2,000 Q&A corpus. On 2026-12-11 the owner explicitly waived this requirement; it is not an acceptance blocker and must not be recreated or falsely claimed as integrated.

## Workstreams and acceptance

1. **Business understanding and context**
   - Audit every supported Main Workspace module and country-aware data loader.
   - Verify cross-module relationships, data freshness, source caps, unavailable-module disclosures, currency separation and evidence provenance.
   - Test comprehensive natural-language business questions against authorized workspace fixtures.

2. **25-pillar completion**
   - Reconcile every ledger entry against active runtime code, imports, tests and deployment state.
   - Finish partial/deferred pillars only where a safe, measurable implementation is justified.
   - No arbitrary tool execution, silent memory writes, self-deployment or bypass of `assistant-confirm`.

3. **Original 2,000 Q&A corpus — waived by owner**
   - The owner has explicitly removed locating or integrating the original corpus from this mission's acceptance criteria.
   - Do not fabricate replacement Q&A or block the mission on this source. Continue using Plivex's existing approved workspace data, document retrieval, memory and 25-pillar implementation.

4. **Reasoning, agents and business actions**
   - Test bounded planning and durable checkpoint/replay behavior.
   - Verify proposal → validation → user confirmation → execution → persisted readback.
   - Exercise failures, retries, idempotency, cancellation, permissions and cross-workspace denial.

5. **Learning and evaluation**
   - Extend synthetic deterministic tests with controlled live-model evaluation only in a privacy-safe, cost-bounded environment.
   - Measure answer grounding, citations, clarification quality, multi-turn continuity, tool success, latency, fallback and cost.
   - Keep feedback and candidate lifecycle owner-controlled; require offline evaluation, approval, staged rollout and rollback.

6. **Audio-first multimodal**
   - Verify native audio input, transcription quality, Hindi/Hinglish intent and authorization separation.
   - Preserve bounded payloads and non-persistence unless a separately approved retention design exists.
   - Video remains deferred until audio acceptance is complete.

7. **Compatibility and release**
   - Preserve the single Main Workspace across IN, US, GB, AE, CA, AU and SG.
   - Run assistant, global/country, browser, Deno, migration, lint, typecheck, build and CodeQL checks on the exact final head.
   - Production migrations, secrets, provider/billing settings, merge and deployment require the established review and explicit approval.

## Mission completion rule

A pillar is complete only when code, integration, focused tests and required operational evidence all exist. CI success alone is not live-model or customer-workspace acceptance. The mission remains open while any required workstream is blocked, partial, unverified or awaiting required credentials/approval. Maintain this document and `docs/PLIVEX_AI_PROGRESS.md` as work proceeds.


## User-selected reference repositories — 2026-12-11

- Added a focused audit at `docs/NOVA_REFERENCE_REPOSITORY_AUDIT.md` for LibreChat, Chanakya AI (Niv AI), WrenAI and Libre WebUI. Mapped their useful patterns to the existing 25 pillars; no new pillar or parallel AI stack is authorized.
- The review explicitly preserves Plivex's current React/Vite + Supabase/PostgreSQL + Cloudflare + Gemini architecture, Main Workspace isolation, and proposal → validation → explicit confirmation → execution → persisted readback for business writes.
- License review is path-aware: LibreChat and Niv AI repositories declare MIT; Libre WebUI declares Apache-2.0; WrenAI is multi-licensed (core/sdk/skills/examples Apache-2.0, docs CC BY 4.0, and other paths may be AGPL-3.0). Any future source reuse requires checking the exact file and retaining notices; architecture-only inspiration is preferred.
- These repositories are not substitutes for the original corpus; the owner has waived that corpus requirement, so no substitute is needed.


## Additional runtime reliability fix — 2026-12-11

- Production telemetry had identified a Gemini `MAX_TOKENS` stream termination. The active shared request policy gave multi-step and analytics requests 2,600 output tokens. The branch now raises only that complex-turn cap to 4,096, leaving simple/business caps unchanged, with regression coverage. This reduces a known truncation risk but does not establish that provider timeouts or all token-limit failures are resolved; authenticated live-model verification remains outstanding.


## Runtime-wiring gaps confirmed — 2026-12-11

- A direct import/call-site audit found no assistant-chat invocation of the persisted agent workflow RPC lifecycle, no embedding API invocation or vector-match call, and no end-to-end live feedback aggregation/candidate lifecycle. The migration and pure helper presence alone are not runtime integration evidence.
- To keep the acceptance ledger truthful, pillars 2 (agent orchestration), 4 (RAG), 13 (specialized models) and 24 (long-term learning) are now marked `partial`, not `integrated`. Focused tests enforce these boundaries until runtime wiring and authenticated evidence are added.
- Lexical OCR retrieval and other already-wired capabilities remain intact. The 2,000 Q&A source remains blocked and must not be fabricated.


## Runtime wiring and learning feedback aggregation — 2026-12-11

- Corrected a false negative in the earlier audit: durable specialist workflows and semantic hybrid RAG are wired through `workspace-platform`, not directly through `assistant-chat`. The actual runtime calls `nova_create_agent_workflow`/`nova_transition_agent_workflow`, executes only allow-listed specialist steps, indexes opted-in OCR documents using Gemini embeddings, calls `nova_match_document_chunks`, merges semantic and lexical results, and lazily backfills the top lexical match. Pillars 2, 4 and 13 are therefore restored to integrated, with call-path regression assertions.
- Added owner-only `nova.learning.collect` and service-role-only `nova_collect_learning_evidence`. It aggregates only feedback/reason counts with a minimum group size of five, over a caller-selected window no longer than seven days and within the previous 90 days. It stores no message content, message identifiers or workspace identifiers. The action is explicit/manual and does not mutate model weights or live prompts.
- Pillar 24 remains partial until the evidence-to-candidate evaluation/review/release lifecycle is exercised with verified evidence and operational runtime proof. Candidate release remains gated by evaluation and explicit owner approval.


## Governed learning lifecycle integration — 2026-12-11

- Added owner-only actions for collecting anonymized evidence, proposing retrieval-only candidates, evaluating, approving/rejecting, staging 10/25/50/100% rollout and rolling back. These use existing server-only RPCs and require both the configured owner identity and active admin membership.
- Candidate evaluation uses the existing bounded fixture benchmark; its result is labeled offline and is not represented as a live-customer benchmark. A proposal cannot alter runtime until passing evaluation, explicit owner approval and explicit staging.
- Fixed runtime consumption of the selected learning config: vector retrieval now uses the selected threshold and top-K, rather than fixed constants. This connects the reviewed configuration to actual semantic retrieval behavior.
- Pillar 24 remains partial until a real authenticated runtime run verifies the end-to-end feedback → evidence → candidate → evaluation → approval → staged retrieval → rollback lifecycle. No self-modifying model weights/prompts or automatic release.


## Owner scope decision — 2026-12-11

- The owner explicitly waived the original 2,000 Q&A corpus requirement. It is no longer a blocker or acceptance criterion. Existing Plivex data, knowledge, document retrieval and 25 pillars remain in scope and must be reused.
- The owner asked to continue with testing and then apply useful patterns from the four selected repositories in the same PR, adapting them to Plivex rather than copying entire applications.
- Implemented the first WrenAI-inspired improvement: assistant-business-analytics now returns machine-readable definitions for its existing six business metrics (source, formula and interpretation). This makes metric meaning explicit to Nova without adding a new pillar, database, dependency or model call. Focused regression coverage was added.


## Persisted learning lifecycle integration test — 2026-12-11

- Expanded the disposable PostgreSQL Phase 6 integration test to execute two anonymized retrieval candidates through persisted proposal, offline evaluation, explicit approval, 100% baseline activation, 10% staging, rollout adjustment to 25%, rollback and audit-event readback. It asserts that rollback restores the prior active configuration and marks the staged candidate/config rolled back.
- Updated pillar 24 evidence to include the SQL integration test. It remains `partial`: CI now proves the database lifecycle and rollback, but no authenticated owner session has yet exercised the complete Edge Function path against a real signed-in owner account. No production data was used.
