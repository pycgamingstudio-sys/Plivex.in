# Plivex Nova — Phase 1 foundation research

**Research date:** 2026-12-09T13:56:15.646Z  
**Base branch:** `main`  
**Base commit:** `53b0cfddbe930ae8f70374e5d60a06f4dfb30fe3`  
**Working branch:** `feat/plivex-nova-upgrade`  
**Scope:** LLM/provider routing, orchestration foundation, typed tool contracts and framework selection.

## Phase 1 outcome

Phase 1 establishes the implementation boundary for Nova's intelligence foundation. The repository already has a production-oriented provider router, deterministic context planning, a tool registry, strict action validation, a separate confirmation/write boundary, provider circuit-breaker logic and Node-testable contracts. Replacing those components with multiple overlapping frameworks would add runtime and operational risk without a demonstrated capability gap.

**Decision:** keep the current React + Vite + Supabase Edge Function architecture. Do not add Python services or new framework dependencies in Phase 1. Adopt the strongest relevant patterns from the four researched projects, and introduce a framework only when a concrete feature requires it and a compatibility spike proves it works in Supabase Edge Functions.

This is an intentional architecture decision, not a claim that all future agent capabilities are complete.

## Existing Plivex foundation inspected

| Area | Current implementation | Phase 1 assessment |
| --- | --- | --- |
| Provider routing | `supabase/functions/_shared/assistant-model-router.mjs` | Existing Gemini-first routing, OpenAI-compatible fallbacks, bounded request budget, provider cooldown/circuit breaker and normalized output. Retain. |
| Provider health | `assistant-provider-circuit-breaker.mjs` and tests | Existing provider permit/cooldown/failure/success tracking. Retain and extend only against measured incidents. |
| Context selection | `assistant-context-query-plan.mjs`, `assistant-context-intent.mjs`, `assistant-request-policy.mjs` | Deterministic context planning and request classification. Retain as the authority for what context is loaded. |
| Tool catalogue | `assistant-tool-registry.mjs` | Explicit read/write capability catalogue and batch normalization. Retain. |
| Action validation | `assistant-action-validation.mjs` and domain validators | Server-side allow-list/schema validation. Model output remains untrusted. Retain. |
| Write authorization | `assistant-chat/index.ts` proposes; `assistant-confirm/index.ts` revalidates and executes | Preserve this trust boundary; no framework may bypass it. |
| Test approach | Node built-in test runner, `npm run test:assistant` | Runtime-portable pure modules are already directly testable. Retain. |

## External repository research

Research inspected each project's README, license and representative implementation source. Findings are limited to the files listed; this is not a complete security or dependency audit of those upstream projects.

### 1. LiteLLM — `BerriAI/litellm`

- Source: https://github.com/BerriAI/litellm
- Inspected: `README.md`, `LICENSE`, `litellm/router.py`.
- License: MIT for content outside `litellm/enterprise/`; enterprise subtree has a separate license and must be reviewed independently.
- Useful patterns: deployment/model grouping, bounded retries and fallbacks, cooldowns, routing strategies, pre-call policy checks, budget/rate-limit checks and health-aware selection.
- Fit: the product's current router already implements a small, purpose-built subset of the critical patterns. LiteLLM is a Python gateway/runtime, not a drop-in library for the current Deno Edge Function.
- Decision: **pattern reuse only**. Do not deploy a separate gateway or add a Python service in this phase. Revisit only if provider count, routing policy complexity, or measured operational load justifies a gateway.

### 2. LangGraph.js — `langchain-ai/langgraphjs`

- Source: https://github.com/langchain-ai/langgraphjs
- Inspected: `README.md`, `LICENSE`; upstream describes durable execution, stateful workflows, streaming, persistence and human-in-the-loop interrupts.
- License: MIT.
- Useful patterns: explicit state, named nodes/edges, checkpointed transitions, bounded loops, interruption for human approval and replayable workflow steps.
- Fit: JavaScript/TypeScript is compatible at the language level, but persistence/checkpointing and package/runtime compatibility with Supabase Edge Functions need a focused spike before adoption. Nova already has a deterministic plan/validate/confirm pipeline.
- Decision: **defer dependency**. Use graph-style explicit states in the existing orchestration where needed; do not add a second orchestration engine until a real long-running workflow requires durable checkpoints.

### 3. PydanticAI — `pydantic/pydantic-ai`

- Source: https://github.com/pydantic/pydantic-ai
- Inspected: `README.md`, `LICENSE`, `pyproject.toml`, `pydantic_ai_slim/pydantic_ai/agent/abstract.py`.
- License: MIT.
- Useful patterns: typed dependencies, schema-constrained outputs, explicit tool context, per-category retry budgets, streaming event contracts, cancellation and structured evaluation.
- Fit: this is a Python SDK and would require a separate Python runtime/service to use directly. Plivex currently validates tool proposals with existing server-side JavaScript modules and Supabase authorization.
- Decision: **pattern reuse only**. Keep Zod/TypeScript/JavaScript validation contracts in the current runtime; do not introduce a Python agent service for the same job.

### 4. LangChain.js — `langchain-ai/langchainjs`

- Source: https://github.com/langchain-ai/langchainjs
- Inspected: `README.md`, `LICENSE`, `libs/langchain-core/src/runnables/base.ts`.
- License: MIT.
- Useful patterns: composable runnable contracts, explicit invocation options, cancellation signals, bounded concurrency, retry/fallback wrappers and structured event streaming.
- Fit: language-compatible, but it overlaps with the existing provider router, stream adapter and deterministic orchestration. Adding it without a concrete integration requirement increases bundle/dependency and debugging surface.
- Decision: **defer dependency**. Reuse the patterns selectively in current modules; evaluate a narrow package spike only when a specific provider/tool integration cannot be implemented cleanly.

## Foundation rules adopted

1. **Provider adapters never execute business writes.** They only return normalized model output.
2. **One canonical router.** Provider choice, timeout, retry, cooldown and fallback policy remain in `assistant-model-router.mjs`.
3. **Context is least-privilege and query-planned.** The model cannot choose arbitrary tables, workspace IDs or unrestricted queries.
4. **Tools are capabilities, not arbitrary functions.** The registry is allow-listed; domain validators reject unsupported or malformed proposals.
5. **Confirmation remains mandatory for writes.** The confirmation endpoint revalidates authorization and business rules before executing.
6. **Idempotency and post-write verification remain backend responsibilities.**
7. **Provider fallbacks preserve privacy constraints.** Do not weaken OpenRouter's deny-data-collection/ZDR policy to make a model respond.
8. **No new Python runtime, external gateway, or agent framework without an ADR, threat review, runtime compatibility proof and measurable benefit.**
9. **Every future orchestration loop must have explicit step limits, total time budget, cancellation behavior and a safe terminal state.**
10. **No capability claim is based on a README or library feature.** It must be implemented and tested in Plivex.

## Phase 1 verification boundary

- Repository instructions and current Nova ownership were inspected.
- The main-branch CI, Cloudflare deploy workflow and CodeQL workflow for the base commit were all reported successful by GitHub Actions.
- Phase 1 changes are documentation/architecture decisions only; no application runtime, database, secret, billing or production deployment changes are included.
- The branch's own CI must pass before this phase is marked complete.
- No external repository code has been copied into Plivex; upstream license notices therefore have not been added to application source.

## Deferred work

- A dedicated LangGraph.js compatibility spike for a real long-running workflow, including checkpoint storage, retries, interrupts, cancellation and Edge runtime compatibility.
- A gateway comparison against LiteLLM only if provider operations outgrow the current in-process router.
- A separate Python agent runtime only if a concrete capability cannot be met safely in the existing JavaScript/Deno stack.
- Runtime code changes when Phase 1 verification reveals a specific gap; no speculative dependency installation.
