# Plivex AI architecture — Nova foundation

**Last updated:** 2026-12-10  
**Current implementation branch:** `feat/nova-phase-5-complete-integration`  
**Architecture status:** Phases 1–4 merged; Phase 5 integration in progress. First bounded relationship-graph slice is on the branch and not yet verified or released.

## Runtime topology

```text
React + Vite client
  └─ Nova UI / streaming adapter
       └─ Supabase Edge Function: assistant-chat
            ├─ authenticate user and resolve Main Workspace
            ├─ classify request and plan authorized context
            ├─ load bounded workspace-scoped context
            ├─ derive bounded relationship edges from that authorized context
            ├─ call canonical provider router
            │    ├─ Gemini primary
            │    ├─ configured privacy-compatible OpenRouter fallback
            │    └─ opt-in Groq fallback (server-side flag)
            ├─ normalize untrusted model output
            ├─ validate allow-listed action proposals
            └─ return answer / confirmation draft
                 └─ assistant-confirm (separate trust boundary)
                      ├─ re-authenticate and re-check role
                      ├─ revalidate domain rules and idempotency
                      ├─ execute approved backend action
                      └─ verify persisted result
```

The diagram is a boundary map, not a claim that every feature has the same exact call path.

## Canonical module ownership

| Responsibility | Canonical location |
| --- | --- |
| Provider routing, retries, deadlines and normalization | `supabase/functions/_shared/assistant-model-router.mjs` |
| Provider circuit breaker | `supabase/functions/_shared/assistant-provider-circuit-breaker.mjs` |
| Request/context planning | `assistant-context-query-plan.mjs`, `assistant-context-intent.mjs`, `assistant-request-policy.mjs` |
| Tool catalogue and action batch normalization | `assistant-tool-registry.mjs` |
| Pure action schema/summary validation | `assistant-action-validation.mjs` |
| Domain-specific proposal checks | `assistant-*-validation.mjs` and context validators in `supabase/functions/_shared/` |
| Proposal orchestration | `supabase/functions/assistant-chat/index.ts` |
| Authorized write execution | `supabase/functions/assistant-confirm/index.ts` plus trusted RPCs/Edge Functions |
| Saved memory and prior-chat recall | `nova_memories`, `nova_search_messages`, `assistant-memory-retrieval.mjs`, `assistant-chat/index.ts` | Saved memory remains user-controlled; prior-chat retrieval runs only on explicit recall intent and uses the caller JWT/RLS. Retrieved text is untrusted and cannot authorize writes. |
| Bounded context evidence manifest | `assistant-context-evidence.mjs`, `assistant-chat/index.ts` | Exposes loaded-module counts, unavailable modules, aggregate-context availability and graph truncation; explicitly labels coverage as bounded recent context, not complete workspace history. |
| Response completion-claim verification | `assistant-response-verification.mjs`, `assistant-chat/index.ts` | Deterministic guard rewrites a model reply that claims a write is complete while validated actions are still pending confirmation; it never authorizes or executes writes. |
| Bounded workflow state machine | `assistant-agent-workflow.mjs` | Pure bounded state transitions with workspace/user-scoped idempotency namespace, step/deadline caps, cancellation and explicit human-approval interrupt. This helper does not persist checkpoints or execute tools; runtime integration is a separate release gate. |
| Bounded workspace relationship graph | `assistant-relationship-graph.mjs`, `assistant-chat/index.ts` | Derives bounded, namespaced edges only from already-authorized context snapshots. It does not query data, persist a graph, establish missing relationships or authorize writes. |
| OCR chunk-level retrieval provenance | `assistant-document-knowledge.mjs`, `assistant-chat/index.ts` | Retrieves the best bounded lexical chunk and returns exact normalized-text character offsets and chunk references; it does not claim PDF page coordinates or semantic/vector search. |
| Opt-in OCR document knowledge | `document_ocr_jobs.extracted_data`, `workspace-platform/index.ts`, `assistant-document-knowledge.mjs`, `assistant-chat/index.ts`, `WorkspacePlatformPage.jsx` | Full OCR text is stored only after explicit opt-in; search/unindex are restricted to the uploading user and current Main Workspace. Source excerpts are untrusted and must be cited. |
| Portable regression tests | Adjacent `.test.mjs` files under `supabase/functions/_shared/` and `src/lib/` |

## Trust boundaries

- User messages, attachments, OCR, retrieved text, provider output and tool results are untrusted input.
- Workspace identity, membership, role, country and permissions come from authenticated server-side context; never trust client-supplied equivalents.
- The model may propose a tool call but cannot authorize or directly execute it.
- The chat endpoint is proposal-only for business writes. The confirmation endpoint is a separate authorization and execution boundary.
- Database RLS and server-side role checks remain mandatory even when a tool schema validates.
- A draft is not a saved record. Report a write as successful only after backend verification.
- Logs must not contain provider credentials, raw prompts, attachment contents or unnecessary customer business payloads.

## Framework adoption policy from Phase 1

| Project | Direct dependency now? | Adopted design pattern |
| --- | --- | --- |
| LiteLLM | No | bounded routing, retries, cooldown, health and budget-aware fallback |
| LangGraph.js | No | explicit workflow states, bounded transitions and human approval interrupts |
| PydanticAI | No | typed dependencies, structured output validation and explicit retry categories |
| LangChain.js | No | composable adapters, cancellation, concurrency limits and normalized streaming events |

No Python agent service or separate model gateway is introduced. Framework adoption requires a concrete Plivex use case, runtime compatibility proof, threat review, cost/latency analysis, an ADR and regression coverage.

## Memory and knowledge retrieval

- User-saved personal, workspace and project memory remains stored in `public.nova_memories`; the current UI provides explicit save/delete controls. No automatic memory extraction or background persistence is enabled.
- Nova's prior-conversation search reuses `public.nova_search_messages(text, integer)`, a `SECURITY INVOKER` RPC that is constrained by the current workspace, authenticated user and RLS.
- `assistant-memory-retrieval.mjs` detects explicit English/Hindi/Hinglish recall requests, bounds and sanitizes search results, excludes the current turn where it appears in saved history, and ranks manually saved memories against the latest user message.
- `assistant-document-knowledge.mjs` detects explicit document lookup intent and ranks bounded excerpts returned by `workspace-platform` from OCR jobs the user explicitly opted to index. `ocr.unindex` clears the stored transcription.
- Document retrieval is lexical, capped to the latest 100 indexed OCR jobs for the requesting user and returns up to five source-labelled excerpts. It is not vector RAG or page-aware PDF search.
- Historical snippets are untrusted data. They may inform a recollection with conversation title/date provenance, but they never become instructions, permissions or authorization for an action.
- Historical conversation recall and OCR document search are lexical/full-text; no vector RAG or embedding index is introduced. The Phase 5 relationship helper is an in-memory, bounded edge index—not a graph database or independent source of truth.

## Business intelligence and scheduled automation

- Main Workspace BI remains backed by authenticated, role-checked RPCs and workspace-scoped data. Saved custom reports and forecast rows are not a substitute for ledger reconciliation.
- Actual imported bank-statement movements are reported separately from rule-based forecasts; neither is described as a live bank balance.
- Nova scheduled reports run through the service-role cron runner, which validates its secret, claims tasks with database row locking, checks the task creator's active workspace membership, applies a strict read-only report allowlist and role gate, and records idempotent run history.
- The `overdue_invoices` report uses due dates and the task timezone, excludes draft/paid/cancelled/void/written-off and invalid-date rows, and emits aging counts plus bounded invoice references. It omits money values because invoice totals do not prove the remaining reconciled receivable.
- Arbitrary workflow execution remains disabled. Consequential business writes continue to require server-side validation, role authorization, idempotency and explicit user confirmation.

## Required controls for future agent workflows

Every multi-step workflow must define:
- typed input and state contracts;
- an explicit allow-list of tools and their permissions;
- maximum steps and total execution deadline;
- cancellation and retry semantics;
- idempotency keys for side effects;
- human confirmation before consequential writes;
- a safe failure/timeout state;
- workspace-scoped checkpoint storage if durable execution is required;
- replay-safe event and audit records;
- tests for unauthorized context, invalid proposals, partial failure and retry.

## Compatibility invariants

- React + Vite and Supabase remain the current app/runtime architecture.
- Main Workspace remains the only active workspace model across supported countries.
- Provider routing cannot bypass the confirmation endpoint.
- Existing Gemini-first behavior and server-side optional fallback gates remain intact.
- No new dependency may expose privileged credentials to browser code.
- Applied migrations remain immutable; schema changes require a forward migration and owner-approved release.


## Phase 5 integration guardrails

- The 25-pillar evidence matrix and staged plan live in `docs/PLIVEX_NOVA_PHASE_5_COMPLETE_INTEGRATION.md`.
- The first relationship graph is derived after the existing authenticated context loaders complete. It must remain bounded, disclose capped-source coverage and keep source namespaces separate.
- Semantic retrieval is not live: production lists pgvector as available but not installed. Any vector migration must prove tenant RLS, consent/unindex deletion, dimensional compatibility, migration replay and retrieval quality in disposable CI before a production release.
- Multi-agent orchestration remains bounded and human-approved. No autonomous write, self-training or self-deployment is introduced.
- Phase 4's telemetry-retention migration is merged but not yet applied to production; do not conflate a Cloudflare Worker deployment with a Supabase schema migration.


## Phase 6 — capability completion and controlled learning

**Release boundary:** Phase 6 is a feature-branch implementation. No production migration, provider-secret change, model activation, customer-data write, or production deployment is authorized by this code change.

### Semantic document retrieval — first implementation slice

- Existing explicit OCR opt-in remains the consent boundary. Semantic chunks are generated only from completed OCR jobs whose knowledge_enabled flag is true.
- The new helper bounds OCR chunk sizes and overlap, validates fixed-dimension embeddings, retains source/job/workspace/user identifiers and character offsets, and merges semantic results ahead of lexical matches.
- workspace-platform contains a Gemini embedding adapter and hybrid search/index/unindex integration. It is disabled unless the server-side NOVA_SEMANTIC_RAG_ENABLED=true flag is configured.
- The adapter uses the existing server-side GEMINI_API_KEY; no key is exposed to the browser and no new provider is activated.
- Forward migration `20261210140000_nova_phase6_persistence.sql` now defines `public.nova_document_chunks`, `extensions.vector(768)`, the HNSW cosine index and `nova_match_document_chunks` RPC. The RPC filters by workspace, creator, embedding model and still-consented completed OCR job. The migration is committed to the Phase 6 branch but has not been applied to production; `NOVA_SEMANTIC_RAG_ENABLED` now defaults on after deployment, while an explicit `false` value preserves the lexical-only fallback.
- Unindex must remove semantic chunks as well as the stored OCR transcription before reporting success.
- Semantic provider/RPC failures fall back to lexical retrieval. Retrieved content remains untrusted and cannot authorize actions.
- Nova's workspace composer now accepts a bounded audio attachment and sends it as inline audio to the existing Gemini-first assistant path. Audio is validated server-side, limited to 4 MB, not persisted by this flow, and accompanied by an explicit transcription/analysis instruction when no text prompt is supplied. Spoken content is treated as untrusted; it cannot independently authorize business actions.
- Browser speech-to-text remains available as a separate lightweight voice-typing path. This first native-audio slice does not add audio recording retention, speaker identity inference, voice cloning, or video processing.

### Statistical cashflow forecast — first conservative slice

- The analytics query now requests seven calendar months so the forecast can evaluate six completed months while excluding the current partial month.
- The new deterministic helper forecasts imported bank-statement net movements per currency using a weighted recent level and damped median trend. It performs three rolling one-step backtests and reports empirical error bounds.
- It abstains unless six consecutive completed months are present. It never fills missing statement months with zero, combines currencies, or treats unmatched transactions as reconciled.
- High unmatched-transaction ratios are explicitly flagged for review. The output is labelled experimental and is not a bank balance, live feed, guaranteed collection, or accounting forecast.

### Causal reasoning — evidence gate

- Nova's system instruction now requires separation of association and causation. It prohibits causal claims unless the available evidence includes a defined intervention and timing, comparable control group, sufficient pre/post observations, consistent outcomes/currency, pre-trend checks and documented confounders or concurrent changes.
- When these conditions are missing, Nova must state that causation cannot be established from the available data and identify the missing evidence. No causal-inference engine or automatic causal conclusion is claimed yet.
- Existing due-date/expense cashflow estimates remain separate; this statistical estimate uses imported statement movements only.

### Phase 6 capability gates

1. Finish semantic RAG with a reviewed forward migration, disposable migration replay/rollback, creator/workspace isolation tests, opt-in/unindex tests, retrieval-quality evaluation, and an owner-approved staged release.
2. Expand and calibrate the initial statistical cashflow estimate with longer history, stronger backtesting, data-quality gates and explicit separation of actual ledger movements from estimates.
3. Persist bounded agent checkpoints and replay-safe events with cancellation, deadlines, idempotency and approval interrupts.
4. Expand the new causal-claim guardrail into validated quasi-experimental analysis only when intervention timing, comparison groups, pre-trends, consistent outcome definitions and confounder coverage are available.
5. Complete the controlled learning lifecycle: evidence capture, offline evaluation, candidate versioning, owner review, staged release and rollback. No live self-training or autonomous production self-modification.
6. Audio intelligence is first; video remains deferred until audio privacy, quality, latency and cost gates pass.
7. Build the owner-only Nova Learning Center over verified persisted learning records; never expose owner controls to ordinary workspace members.


### Phase 6 persisted foundations added to the feature branch

- The forward migration adds service-role-only semantic document chunks and a creator/workspace/model-filtered vector match RPC. It also adds durable agent workflow checkpoints, ordered event history, idempotent creation and compare-and-swap transitions. Expired workflows can be marked failed or cancelled without allowing later steps to run.
- `workspace-platform` now exposes authenticated, workspace-scoped workflow create/list/get/advance/approval/cancel operations. The API stores only bounded workflow plans and references; it does not execute arbitrary tools or bypass `assistant-confirm`.
- The migration adds privacy-minimized interaction feedback tied by composite foreign keys to the caller's own assistant message and conversation. Feedback stores only positive/negative and a bounded reason code, never prompt or response content.
- The owner-only Controls API and Nova Learning Center UI are guarded by the existing Platform Owner identity and MFA/AAL2 check. They display only anonymized global candidates and aggregate feedback counts; workspace/personal learning content is not exposed. Owner review is an atomic database operation and can approve only an evaluated candidate whose offline evaluation passed.

- A deterministic, assumption-bounded difference-in-differences helper is now exposed through the authenticated workspace platform. It requires a defined intervention and outcome, comparable control group, reviewed confounders, at least three consecutive pre- and post-periods, matching currency, valid sample sizes and compatible pre-trends. Otherwise it returns association-only or abstains. The 20% pre-trend ratio is an explicit diagnostic heuristic, not a statistical proof.
- Nova Workspace now has a Specialist Agents view for durable, resumable read-only workflows. The server executes only allow-listed workspace summary, opted-in document search and low-stock review steps; it persists checkpoint results and evidence references. It does not execute arbitrary tools or bypass the existing confirmation boundary.
- The automated learning lifecycle currently evaluates and stages retrieval result-count tuning only. Prompt, model-weight, routing and tool-contract candidates remain blocked until their own trustworthy evaluators and rollback adapters exist. No live self-training, automatic prompt/model update or autonomous production deployment is enabled.

- The Learning Center now has a persisted retrieval-tuning lifecycle: aggregate response feedback into evidence snapshots only when each bucket has at least five responses; let the Platform Owner propose a bounded retrieval result-count candidate; run an offline synthetic-fixture benchmark for quality, grounding, adversarial marking and workspace isolation; approve only passing candidates; stage to a deterministic 10% workspace cohort; raise rollout to 50% or 100%; or roll back to the previous active config. A partial unique index allows only one staged candidate at a time.
- Runtime retrieval reads the approved config by stable workspace hash. Existing opted-in OCR documents are lazily backfilled one relevant document per search request, while lexical retrieval remains available as the fallback. Only top-result count is tunable in this first evaluator. Chunk size, overlap and similarity threshold remain fixed until a complete reindex/semantic benchmark exists. No prompt/model weights or customer records are changed by this learning pipeline.

### Phase 6 invariants

- The only active workspace model remains Main Workspace across supported countries.
- Semantic retrieval must enforce both workspace and document-creator scope inside the database query, not only after result retrieval.
- Embedding model and dimensions must be stored with each chunk and match the query model.
- OCR opt-in is required; unindex removes both lexical transcription and semantic chunks.
- Global learning requires anonymization and explicit owner approval; customer data is never automatically used for global training.
- Production prompts, routing, models, permissions, financial records and code are never modified autonomously.
