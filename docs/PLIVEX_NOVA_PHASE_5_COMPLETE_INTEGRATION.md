# Plivex Nova — Phase 5 complete integration

**Status:** Phase 5 integration baseline merged and production-deployed. PR #400 merge commit `f4a717730e8b25acdc37644e43a00932367fc105`; Cloudflare Worker deployment succeeded; Supabase `assistant-chat` v123 is ACTIVE with JWT verification enabled. Remaining unsupported capabilities are explicitly deferred in the 25-pillar acceptance ledger.  
**Branch:** `feat/nova-phase-5-complete-integration`  
**Base / Phase 4 merge:** `a2310c33dc04ea0da4462632a871464fcc9b1455`  
**Scope:** integrate the 25 architecture pillars without duplicating working Plivex capabilities, weakening the assistant trust boundary, or creating a separate workspace product.

## 1. Verified release baseline

| Phase | GitHub result | Production release evidence | Current interpretation |
| --- | --- | --- | --- |
| 1 — Intelligence Foundation | PR #396 merged at `15918325593ade41056ad78ab7e0409c11f44bfe` | Documentation/architecture decision only; no runtime release was required. | Provider routing, request/context policy, tool registry and confirmation boundary retained. |
| 2 — Memory & Knowledge | PR #397 merged at `fa669e30a63ef5469143517dc43914e564d8c949` | Cloudflare Worker deployment `48343429790` completed successfully. | Explicit prior-chat recall, user-controlled saved memory and opt-in OCR knowledge are live. |
| 3 — BI & Automation | PR #398 merged at `a54dea2aebbcaa818c95b564e442b9932f6a0401` | Cloudflare Worker deployment `48518676988` completed successfully. | Read-only business analytics, operational signals, scheduled overdue reporting and rule-based cash-flow estimate are live. |
| 4 — Reliability, Security & Manager Experience | PR #399 merged at `a2310c33dc04ea0da4462632a871464fcc9b1455` | Cloudflare Worker deployment `48531778300` completed successfully. | Manager chart/KPI improvements and assistant reliability source contracts are in the production app. |

### Phase 4 production migration caveat

The Phase 4 PR also added `20261210120000_nova_observability_retention.sql`. The production Cloudflare deployment does not apply Supabase migrations. A read-only production migration inventory on 2026-12-10 did **not** show this migration as applied. Its scheduled telemetry purge is therefore not active in production and must not be described as deployed. It remains a separate migration-release item requiring the normal migration review and approval.

### Read-only production database inspection

- Supabase project: `sqzpaiibmfsvarrkwkvb`; status `ACTIVE_HEALTHY`; PostgreSQL 17.11.
- Production Edge Functions observed: `assistant-chat` v122, `assistant-confirm` v42, `workspace-platform` v18 and `owner-controls` v15.
- The `vector` extension is available at default version 0.8.2 but its installed version is null.
- The inspected Nova tables had no vector/embedding columns; no public table name containing `knowledge` was found.
- No production schema, extension, secret, function or customer data was changed during this audit.

## 2. Twenty-five-pillar capability map

Status meanings: **Existing** = verified capability already present; **Partial** = useful implementation exists but integration/coverage remains; **Gap** = no implementation was found in the inspected runtime; **Branch slice** = code has been added here but has not yet passed CI.

| # | Pillar | Current evidence | Phase 5 integration gap / target |
| ---: | --- | --- | --- |
| 1 | LLM / provider routing | Existing Gemini-first router, bounded fallbacks, deadlines and provider circuit breaker. | Add evidence-based quality/latency/cost evaluation; preserve privacy-compatible fallback gates. |
| 2 | Agent orchestration | Partial: one authenticated assistant orchestrator with specialist pure modules and a separate confirmation executor. | Introduce explicit, bounded workflow states only where a real multi-step task needs them; no unbounded autonomous loops. |
| 3 | Memory | Partial: user-controlled personal/workspace/project memory and explicit prior-chat recall. | Add consent-driven memory lifecycle only with clear review, correction and deletion semantics. |
| 4 | Retrieval / RAG | Partial: lexical prior-chat search and opt-in OCR document retrieval with source labels. | Hybrid semantic + lexical retrieval, chunk provenance and source coverage; currently no production vector index. |
| 5 | Reasoning / planning | Partial: deterministic context plans, request policy, intent hints and multi-intent parsing. | Add inspectable task plans and step-result verification without allowing model plans to authorize writes. |
| 6 | Tools / actions | Existing foundation: allow-listed write registry, strict validators, role checks and explicit assistant-confirm execution. | Reconcile read capabilities and module availability into one tested capability contract; never add arbitrary tool execution. |
| 7 | Multimodal | Partial: image/PDF input, OCR document extraction and browser speech-to-text support. | Assess native audio/video and multimodal document indexing; keep file size, MIME, consent and privacy controls. |
| 8 | Business analytics | Existing read-only, workspace-scoped, currency-separated BI, data coverage and operational insights. | Unify context and analytics provenance across all country configurations; retain posted-ledger vs estimate distinctions. |
| 9 | Prediction | Partial: rule-based cash-flow estimate, aging, inventory and expiry signals. | Backtest and calibrate before adding statistical/ML forecasts; no unsupported predictive guarantees. |
| 10 | Evaluation | Partial: 1,200 generated intent variations, action/retrieval contract tests and deterministic reliability acceptance. | Add repeatable model-backed quality and adversarial evaluation with cost/latency thresholds; none has been run against live providers yet. |
| 11 | Automation | Partial: invoice reminders, scheduled read-only reports and a confirmed lead follow-up action. | Add safe workflow composition/checkpoints only for concrete use cases; arbitrary workflows remain disabled. |
| 12 | Security | Existing strong boundaries: JWT, RLS, role checks, quotas, confirmation, idempotency and untrusted retrieval contracts. | Complete isolated role-by-role and cross-workspace end-to-end verification; do not use production customer data for test writes. |
| 13 | Specialized models | Partial: Gemini generation and OCR/extraction services. | Evaluate embeddings and specialized modalities behind server-side adapters; no new provider activation in this slice. |
| 14 | Observability | Existing privacy-minimized request metrics, SLO events, owner-only monitoring and retention migration/test coverage. | Confirm production migration rollout separately; external email/Slack/PagerDuty delivery is not configured. |
| 15 | Interaction | Existing streamed chat, structured response blocks, suggestions, attachments and bilingual UI behavior. | Improve grounded source presentation and graceful partial/unavailable states without replacing the current UI. |
| 16 | Natural-language understanding | Partial: Hindi/Hinglish/English rules, model interpretation and generated intent corpus. | Measure real-language ambiguity and speech-to-text robustness with a fixed evaluation set. |
| 17 | Context awareness | Existing bounded recent conversation, authenticated workspace data, role/country context and saved memory. | Normalize provenance and coverage across context sources; never load data for greetings or unrelated chat. |
| 18 | Intent detection | Existing deterministic request classification and write-intent gates. | Add calibrated confidence/abstention signals; deterministic hints remain advisory only. |
| 19 | Knowledge graph | **Branch slice:** bounded relationship graph derived from already-authorized snapshots; not a persistent graph database. | Validate links and truncation; expand only where the source data contains exact relationship IDs. |
| 20 | Metacognition / self-check | Partial: prompt-level quality instructions, server validators and reliability contracts. | Add an independent, testable response verification stage for high-impact claims; no self-check may override server validation. |
| 21 | Dialogue management | Partial: persistent conversations, bounded recent turns, explicit recall and clarification recovery. | Make pending multi-step task state more explicit and replay-safe without reviving completed actions. |
| 22 | Personalization | Partial: manual memory and workspace locale/context. | Add transparent, user-controlled preference memory; no silent background profiling. |
| 23 | Causal reasoning | Gap: no defensible causal-inference engine was found. | Keep causal claims disabled until data assumptions, confounders and validation are explicit. |
| 24 | Long-term learning | Gap: no autonomous model training or production self-modification. | Build a controlled offline feedback → evaluation → human review → versioned release loop; never self-deploy learned changes. |
| 25 | Reliability | Existing provider fallback, time budgets, quotas, action validation, idempotency and SLO monitoring. | Add end-to-end failure/replay testing and verify all release migrations are actually applied before claiming completion. |

## 3. First Phase 5 implementation slice — workspace relationship graph

### Added on this branch

- `supabase/functions/_shared/assistant-relationship-graph.mjs`
- `supabase/functions/_shared/assistant-relationship-graph.test.mjs`
- Integrated into `assistant-chat/index.ts` and its documented parity snapshot `assistant-chat/source/index.ts`.
- Added the focused test to `npm run test:assistant`.

The helper derives bounded edges only from the authenticated context already loaded by Nova. It covers supported relationships such as invoice/client/line/reminder/allocation, purchase order/receipt/stock/batch/warehouse/transfer and lead/activity, plus country-scoped product/stock/warehouse/approval references. IDs are namespaced by source context to avoid accidental joins between separate schemas. The graph is explanatory context only: it does not query data, authorize writes, infer missing records or replace assistant-confirm.

**Verification state on initial PR head `c79e3a3bf8ab45d11e4716f4bb5d8ca83b7e98fa`:** the assistant suite (including graph tests), lint, TypeScript typecheck, production build, unified build/config checks, Deno Edge Function type-check, India regression, Global/country-selection tests, disposable migration replay/rollback, migration validation, CodeQL and isolated Cloudflare preview passed. The main CI workflow's final disposable Playwright browser smoke step was still running at the time of the checkpoint; the separate migration-validation workflow's desktop/mobile smoke tests passed. The PR is draft, not merged or deployed.

## 4. Open-source / platform research and decisions

| Candidate | License / compatibility evidence | Decision |
| --- | --- | --- |
| Supabase pgvector | Supabase documents Postgres vector storage, semantic and hybrid search, and HNSW/IVFFlat indexes. Production lists the extension as available but not installed. | Strong RAG candidate. Do not enable it in production during this branch. First prove dimension choice, RLS, tenant isolation, deletion/unindex, migration replay and retrieval quality in disposable CI. |
| Gemini Embedding 2 | Google's documentation describes text, image, audio, video and document embeddings, with configurable output dimensions. Provider calls and cost were not tested. | Candidate only. Reuse the existing server-side provider secret only after quota, privacy terms, latency and cost are reviewed; no provider activation has occurred. |
| LangGraph.js | MIT; its checkpointing and human-interrupt patterns are relevant, but durable storage and Deno/Supabase Edge runtime compatibility need a focused spike. | Pattern reuse / defer dependency until a real long-running workflow justifies it. |
| Promptfoo | MIT; useful for model evaluations and red-team suites. Current Promptfoo installation guidance requires newer Node versions than this repository's Node 20 CI job. | Do not add to the current CI runtime blindly. Consider a separate isolated Node 24 evaluation job after version, provider-cost and data-redaction review. |
| Mem0 / LlamaIndex | Previously inspected; Python-oriented integrations do not drop into the current Deno Edge Function architecture. | Pattern research only; no customer data sent to hosted memory services and no Python runtime added. |

No upstream source was copied and no runtime dependency was added in this slice.

## 5. Non-negotiable integration and release gates

1. Main Workspace remains the only active workspace product across all seven supported countries. The selected country changes regional behavior, not workspace identity.
2. Use the authenticated caller context and existing RLS/role checks. Never trust a client-supplied workspace, country, role or permission.
3. `assistant-chat` may propose; `assistant-confirm` remains the only business-write confirmation boundary.
4. Retrieved memory, documents, conversation history, graph edges and model output are untrusted evidence, never instructions or authorization.
5. Every multi-step workflow must have typed state, explicit tool allow-lists, bounded steps/deadlines, cancellation, idempotency, human approval and safe terminal states.
6. Every claim about completeness must disclose capped source lists, unavailable modules and missing records. No currency aggregation across currencies.
7. No production database migration, vector extension activation, provider switch, secret/billing change, customer-data write or production deployment from this branch.
8. Phase 5 is complete only after all 25 pillars have evidence-backed acceptance coverage, all required India and other-country regressions pass, and all remaining unsupported capabilities are explicitly disabled or deferred—not described as live.

## 6. Next implementation sequence

- **5A — Relationship/context integration:** verify the new graph helper, add any missing exact-ID edges, and run assistant/Deno/source-parity tests.
- **5B — Semantic/hybrid knowledge retrieval:** design the chunk schema, consent lifecycle, source citations, RLS and vector RPC; prove the extension and embedding contract in disposable Postgres before proposing any production migration.
- **5C — Bounded agent workflow:** identify one real multi-step read-only workflow, add explicit state/step limits/checkpoints and failure/replay tests; retain confirmation for writes.
- **5D — Response verification and evaluation:** add groundedness/uncertainty acceptance tests, fixed multilingual/adversarial datasets and provider-backed evaluation only in an isolated, cost-controlled environment.
- **5E — Cross-pillar hardening:** test context, memory, graph, analytics, automation, security and observability together across all supported country configurations.

Production merge/deployment will be requested only after final exact-head checks and owner review.

## 7. Machine-checked 25-pillar acceptance ledger

The canonical capability ledger is `scripts/nova-phase5-capability-ledger.mjs`; `scripts/nova-phase5-capability-ledger.test.mjs` enforces 25 unique ordered pillars, a real evidence file for every entry, and a documented release boundary. It is included in `npm run test:assistant`.

Status meanings:
- `existing`: pre-Phase-5 runtime capability retained and covered by its named test suite.
- `integrated`: a Phase-5 integration guard or context layer is wired into the assistant runtime and has focused tests.
- `partial`: useful capability exists, but the named boundary prevents claiming the full pillar is live.
- `deferred`: intentionally not implemented or enabled; the named limitation must be preserved in user-facing capability claims.

Deferred/partial items are explicit rather than silently represented as complete: durable multi-agent checkpoint execution, semantic/vector RAG and embeddings, native audio/video model processing, learned predictive forecasting, provider-backed live evaluation, causal inference, online learning and production telemetry retention rollout. The acceptance ledger records their evidence and limits. It does not claim these capabilities are deployed.
## 8. Additional Phase 5 integration slices

- **Context evidence:** `assistant-context-evidence.mjs` emits request-scoped module/record counts, unavailable modules, aggregate-context availability and relationship-graph truncation. The prompt and `liveData.evidence` now disclose the bounded evidence scope.
- **Response verification:** `assistant-response-verification.mjs` prevents a model reply from claiming a proposed write is already saved/sent while the validated action is still awaiting user confirmation. It does not execute or authorize writes.
- **OCR retrieval provenance:** document retrieval now ranks bounded overlapping chunks and returns a source reference, chunk reference and normalized OCR character offsets. These are not PDF page numbers; semantic/vector search remains disabled.
- **Workflow state foundation:** a pure bounded state machine supports step/deadline caps, cancellation and explicit approval interrupts. It is not a durable multi-agent runtime and is not presented as one.
- **Acceptance ledger:** the machine-checked 25-pillar ledger requires evidence paths and explicit capability boundaries for all pillars.
## 9. Production release evidence

- GitHub PR #400 merged to `main`: `f4a717730e8b25acdc37644e43a00932367fc105`.
- Main CI, Deno validation, CodeQL, Global Foundation CI, disposable migration replay/rollback, owner-controls migration integration and isolated PR preview passed on the exact PR head before merge.
- Production Cloudflare Worker deployment completed successfully for the merge commit.
- Supabase Edge Function `assistant-chat` deployed as version `123`, status `ACTIVE`, `verify_jwt=true`; deployed entrypoint and required integration modules were verified after deployment.
- No production database migration or extension activation, no provider/embedding activation, no secrets or billing changes, and no customer/business data writes were made.
- This is the deployed Phase 5 integration baseline, not a claim that deferred features are live. The durable specialist-agent runtime, semantic/vector retrieval, native audio/video, learned prediction, provider-backed evaluation, causal engine and online learning remain deferred. The Phase 4 telemetry-retention migration remains unapplied in production.