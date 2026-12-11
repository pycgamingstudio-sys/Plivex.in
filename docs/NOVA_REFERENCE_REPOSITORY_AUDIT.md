# Nova reference repository audit

**Date:** 2026-12-11  
**Purpose:** Use four user-selected open-source projects as engineering references for strengthening existing Plivex Nova capabilities. These are references, not a request to transplant four applications or add a parallel AI stack.

## Repositories inspected

| Reference | Repository | License observed | Relevant design patterns |
|---|---|---|---|
| LibreChat | https://github.com/LibreChat-AI/LibreChat | MIT | Multi-provider model access, agent/tool orchestration, MCP, subagents, human-in-the-loop questions and approvals, recoverable background responses, streaming, multimodal interaction, secure multi-user controls. |
| Chanakya AI (Niv AI) | https://github.com/kulharir7/niv_ai | MIT | Two-model routing (fast tool selection then answer generation), chained MCP tools, Hindi/English business workflows, voice, OCR/document handling, KPI cards, report drill-down, dry-run/bulk operations, structured response formatting. |
| WrenAI | https://github.com/Canner/WrenAI | Multi-license: core/sdk/skills/examples Apache-2.0; docs CC BY 4.0; other paths may be AGPL-3.0 | Governed semantic/business context layer, metric and dimension definitions, approved joins, examples, context retrieval, SQL planning/validation, query guardrails, dashboards and traceable business definitions. |
| Libre WebUI | https://github.com/libre-webui/libre-webui | Apache-2.0 | Hybrid document retrieval with citations, provider abstraction, persistent task workspaces, multi-step agent task lifecycle, artifact creation, verified action outcomes, evaluation/monitoring, voice and private knowledge management. |

License observations are repository-level starting points only, not blanket permission to copy every file. WrenAI is explicitly multi-licensed; any future code reuse must first check the exact file path and its applicable license. Preserve required notices for any copied portions. This mission can use architectural inspiration without copying source code.

## Capability mapping to Plivex's existing 25 pillars

- **Pillars 1, 2, 5, 6, 21, 25 — routing, agents, planning, tools and dialogue reliability:** study LibreChat's agent orchestration, subagent boundaries, tool approval, ask-user pause/resume, background response recovery and model routing; study Chanakya's fast-tool-selector/big-answer-model pattern. Apply only where it improves the existing router, durable workflow, confirmation and stream-recovery path.
- **Pillars 3, 4, 17, 19, 22 — memory, RAG, context, knowledge graph and personalization:** study Libre WebUI's hybrid retrieval/citation and private knowledge patterns; WrenAI's explicit business definitions, approved joins, units, enums and examples as structured context. Reuse Plivex's existing document and relationship retrieval rather than adding a competing store.
- **Pillars 7, 15, 16, 18 — multimodal and interaction intelligence:** study Chanakya's Hindi/English voice and OCR flows and LibreChat/Libre WebUI's voice, multimodal and streaming interaction. Audio remains higher priority than video.
- **Pillars 8, 9, 23 — analytics, prediction and causal reasoning:** study WrenAI's governed semantic layer and query validation, plus Chanakya's KPI/drill-down/report presentation. All SQL and analytics must remain read-only or pass existing permission, validation and confirmation rules for writes.
- **Pillars 10, 14, 24 — evaluation, observability and controlled learning:** study LibreChat and Libre WebUI's evaluation/monitoring and WrenAI's reviewable business definitions. Do not treat self-reported scores or static benchmark passes as live model quality.
- **Pillars 11, 12, 13, 20 — automation, security, specialist models and metacognition:** study Chanakya's dry-run/bulk workflow design and LibreChat/Libre WebUI's approval and isolated task patterns. Do not import shell/desktop autonomy into customer workspaces; preserve explicit confirmation, workspace isolation and server-side authorization.

## Plivex integration constraints

1. **No parallel product or duplicated stack.** Keep Plivex's React/Vite, Supabase/PostgreSQL, Cloudflare Edge and Gemini architecture. Do not transplant Frappe/ERPNext, a second backend, a second chat UI, or a competing agent framework.
2. **No new pillar.** Each accepted improvement must map to one or more existing 25 pillars and close a verified gap in the current implementation.
3. **Inspect before editing.** Trace the current Plivex module, identify the concrete gap, then make the smallest compatible change and add focused regression tests.
4. **Business truth over presentation.** Cards, charts, badges, drill-downs and generated SQL must use authorized live workspace data, correct currency/country context, and source evidence. No fabricated KPIs or unsupported SQL.
5. **Safe business actions.** Keep proposal → validation → explicit user confirmation → execution → persisted readback. Dry-run previews must not silently execute writes.
6. **Workspace security.** Enforce tenant/workspace boundaries server-side for every retrieval, query, agent and tool path. UI isolation alone is insufficient.
7. **Runtime proof.** Distinguish code presence, test pass, preview deployment, production deployment, configuration, invocation and successful business outcome. Do not claim live behavior without runtime evidence.
8. **Compatibility and cost.** Avoid adding infrastructure, paid services, new model calls or dependencies unless a measured gap requires them and the owner approves the cost/security impact.

## Next engineering action

Use this map while completing the current mission: inspect existing implementations and tests for the mapped capabilities, record concrete gaps, and implement only the gaps that are demonstrably missing or failing. The owner explicitly waived the original 2,000 Q&A corpus requirement on 2026-12-11. Do not recreate or search for a substitute corpus; continue using Plivex's existing approved data, memory, document retrieval and 25 pillars.


## Implemented reference-inspired changes

| Reference pattern | Existing Plivex capability reused | Change in this mission | Verification |
|---|---|---|---|
| WrenAI governed semantic definitions | `assistant-business-analytics.mjs` | Added explicit source, formula and interpretation for six existing metrics; assistant system guidance now requires those definitions and their caveats. No new database or query engine. | Focused analytics tests; exact-head CI pending after final source snapshot sync. |
| Chanakya AI Hindi/English voice workflow | `assistant-speech.mjs` | Added Roman Hindi/Hinglish detection even when browser locale is English; Devanagari and ordinary English behavior remain covered. | Focused speech-language regression tests; exact-head CI pending after final source snapshot sync. |
| LibreChat recoverable streaming and approval | PR #405 stream recovery, existing action confirmation and agent workflow modules | Reused existing implementation; no second stream or agent framework added. Further changes only if audit reveals a concrete missing behavior. | PR #405 had its own merged/deployed verification; current PR checks are separate. |
| Libre WebUI private document retrieval and citations | Existing opted-in document search, workspace RLS, bounded snippets and source references | Reused existing retrieval and provenance path; no new knowledge store or desktop/shell execution imported. | Existing document knowledge tests; current PR CI reruns. |

### Exact-head check note

A CI failure was found on commit `a7aa3e7`: the deployment-source snapshot test detected that `assistant-chat/source/index.ts` did not match the edited Edge Function entrypoint. The source snapshot has now been synchronized to the exact current `assistant-chat/index.ts`. The failing CI run is superseded; final acceptance must use checks from the latest branch head only.
