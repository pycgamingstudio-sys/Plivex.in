# ADR-0001: Keep Nova's intelligence foundation native to the existing runtime

- **Status:** Accepted for Phase 1
- **Date:** 2026-12-09T13:56:15.646Z
- **Decision owners:** Plivex product owner / engineering

## Context

Phase 1 evaluated LiteLLM, LangGraph, PydanticAI and LangChain against the current Plivex Nova implementation. Plivex runs React + Vite with Supabase Edge Functions and Node-testable JavaScript helpers. Nova already has a Gemini-first multi-provider router, bounded fallback budget, provider circuit-breaker, context query planning, an explicit tool registry, server-side validators, and a separate confirmation endpoint for authorized writes.

The researched projects provide useful production patterns, but their runtime and capability boundaries overlap with existing code. LiteLLM and PydanticAI are Python projects; LangGraph.js and LangChain.js are JavaScript-compatible but add orchestration/abstraction layers that are not yet justified by a concrete missing capability.

## Decision

Do not add any of these four frameworks as a Phase 1 runtime dependency. Preserve the existing provider router, request planner, tool registry, domain validators and confirmation boundary. Adopt selected design patterns in those canonical modules and document explicit gates for future framework adoption.

## Alternatives considered

1. **Deploy LiteLLM as a separate gateway.** Rejected for now: adds another service, network hop, secrets/configuration surface and operational dependency while the existing router already supports current provider fallback needs.
2. **Replace Nova orchestration with LangGraph.js.** Deferred: potentially valuable for genuinely long-running, checkpointed workflows, but current proposal/confirmation flows are bounded and already explicit. First prove Supabase Edge runtime, checkpoint persistence and replay behavior with a focused spike.
3. **Move Nova to PydanticAI.** Rejected for current architecture: would require a Python runtime and cross-service trust boundary while duplicating typed validation already available in the current TypeScript/JavaScript stack.
4. **Adopt LangChain.js as the general agent layer.** Deferred: the current router, stream adapter and tool contracts already cover the required baseline. Add only for a specific provider/tool integration that demonstrably reduces code and risk.

## Security and data implications

- No new network service, API key, model provider or data processor is added.
- Existing workspace isolation, RLS, server-side authorization, confirmation and idempotency controls remain authoritative.
- No provider privacy setting may be weakened to improve availability.
- No raw customer content is sent to a newly introduced service.

## Consequences

Positive:
- Avoids redundant abstractions and a Python/JavaScript split.
- Preserves tested business-write trust boundaries.
- Keeps the current operational footprint and deployment model.

Trade-offs:
- Advanced durable multi-step workflows still need a future focused design and checkpoint store.
- Provider routing remains a Plivex-owned implementation and needs ongoing regression tests.
- Selected patterns must be implemented and tested locally rather than relying on framework guarantees.

## Adoption gate

Reconsider a framework only when a concrete requirement is documented, a compatibility spike passes in the target runtime, security/privacy/cost/latency are reviewed, and a rollback plan plus regression tests are included.
